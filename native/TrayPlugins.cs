using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace DshWebDesk
{
    internal sealed class TrayPluginRow
    {
        public readonly string Id;
        public readonly string Name;
        public bool? Enabled;
        public bool Busy, Pending;
        public string Bundle;

        public TrayPluginRow(string id, string label)
        {
            Id = id;
            Name = label ?? id;
        }
    }

    internal sealed partial class TrayAppContext
    {
        // Rows survive closing and reopening a popup during a change.
        private readonly Dictionary<string, TrayPluginRow> _pluginRows = new Dictionary<string, TrayPluginRow>();

        private const string ManagePlugins = "webdesk:manage";

        private void LoadTrayPlugins()
        {
            if (_activePopup == null || _activePopup.IsDisposed) return;
            var rows = new List<TrayPluginRow>();
            bool show = _isReady && _settings.trayShowPlugins;
            foreach (var id in new List<string>(_pluginRows.Keys))
                if (!show || !_settings.TrayPageLabels.ContainsKey(id)) _pluginRows.Remove(id);
            if (show) foreach (var id in _settings.trayPlugins)
            {
                string label = _settings.TrayPageLabels[id];
                TrayPluginRow row;
                if (!_pluginRows.TryGetValue(id, out row) || row.Name != label)
                    _pluginRows[id] = row = new TrayPluginRow(id, label);
                rows.Add(row);
            }
            _activePopup.SetPlugins(rows, ToggleTrayPlugin, OpenTraySettings,
                () => QueryPlugins(null),
                show ? (Action)(() => OpenTraySettings(ManagePlugins)) : null);
        }

        private MainWebWindow _pluginWindow;

        private void ClosePluginWindow()
        {
            if (_pluginWindow != null && !_pluginWindow.IsDisposed) _pluginWindow.ForceClose();
            _pluginWindow = null;
        }

        private void OpenTraySettings(string id)
        {
            if (!_isReady || !_settings.trayShowPlugins || (id != ManagePlugins && !_settings.TrayPageLabels.ContainsKey(id))) return;
            if (_pluginWindow != null && !_pluginWindow.IsDisposed && _pluginWindow.PluginPageId == id)
            {
                _pluginWindow.RestoreAndFocus();
                return;
            }
            ClosePluginWindow();
            var window = new MainWebWindow(_appIcon, _appIconPath, TryLoadImageUnlocked(_appPngPath),
                _webViewDataDir, () => true, () => _settings.ResolveDarkMode(), WriteLog,
                ownsPixelPng: true, initialSubtitle: "正在加载插件设置...", pluginPageId: id);
            _pluginWindow = window;
            window.FormClosed += (s, e) =>
            {
                if (ReferenceEquals(_pluginWindow, window)) _pluginWindow = null;
                if (!_isExiting) SampleMemory();
            };
            window.BrowserFailed += () =>
            {
                if (window.IsDisposed || _isExiting) return;
                window.ForceClose();
                ShowLocalToast("warning", "插件设置加载失败", "请从托盘重新打开。");
            };
            window.NavigateTo(_serviceUri, _serviceUri.AbsoluteUri);
            window.RestoreAndFocus();
        }

        private void ToggleTrayPlugin(TrayPluginRow row)
        {
            if (row.Busy || !row.Enabled.HasValue || string.IsNullOrEmpty(row.Bundle)) return;
            QueryPlugins(row);
        }

        // One in-flight inventory for the full menu. Reopening during a write
        // reuses that operation; its response includes all rows for this service.
        private int _pluginQueryGeneration = -1;

        private void QueryPlugins(TrayPluginRow target)
        {
            if (!_isReady || !_settings.trayShowPlugins || _pluginRows.Count == 0 ||
                _pluginQueryGeneration == _dshGeneration || _serviceUri == null ||
                !_serviceUri.IsLoopback || string.IsNullOrEmpty(_ipcSecret)) return;
            if (target != null && !_settings.TrayPageLabels.ContainsKey(target.Id)) return;
            var endpoint = new Uri(_serviceUri, "/dsh-webdesk/api/tray-plugin");
            var generation = _pluginQueryGeneration = _dshGeneration;
            var secret = _ipcSecret;
            var data = new Dictionary<string, object>();
            if (target == null) data["read"] = true;
            else
            {
                data["id"] = target.Id;
                data["bundle"] = target.Bundle;
                data["enabled"] = !target.Enabled.Value;
            }
            foreach (var row in _pluginRows.Values)
            {
                row.Busy = true;
                row.Pending = target == null || row.Bundle == target.Bundle;
            }
            RefreshPluginMenu();
            ThreadPool.QueueUserWorkItem(_ =>
            {
                var states = new Dictionary<string, Dictionary<string, object>>();
                bool ok = false, restart = false;
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create(endpoint);
                    req.Method = "POST";
                    req.Proxy = null;
                    req.AllowAutoRedirect = false;
                    req.ContentType = "application/json; charset=utf-8";
                    req.Headers["X-Dsh-WebDesk-Secret"] = secret;
                    req.Timeout = req.ReadWriteTimeout = target == null ? 12000 : 36000;
                    const int limit = 65536;
                    var json = new JavaScriptSerializer { MaxJsonLength = limit };
                    var bytes = Encoding.UTF8.GetBytes(json.Serialize(data));
                    req.ContentLength = bytes.Length;
                    using (var stream = req.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
                    using (var res = (HttpWebResponse)req.GetResponse())
                    using (var reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                    {
                        var buffer = new char[2048];
                        var text = new StringBuilder();
                        int length;
                        while ((length = reader.Read(buffer, 0, buffer.Length)) != 0)
                        {
                            if (text.Length + length > limit) throw new InvalidDataException();
                            text.Append(buffer, 0, length);
                        }
                        var result = json.Deserialize<Dictionary<string, object>>(text.ToString());
                        object value;
                        if (result.TryGetValue("states", out value) && value is System.Collections.IList)
                        {
                            foreach (var item in (System.Collections.IList)value)
                            {
                                var state = item as Dictionary<string, object>;
                                object id;
                                if (state != null && state.TryGetValue("id", out id) && id is string)
                                    states[(string)id] = state;
                            }
                            ok = result.TryGetValue("ok", out value) && true.Equals(value);
                            restart = result.TryGetValue("restart", out value) && true.Equals(value);
                        }
                    }
                }
                catch (WebException ex) { if (ex.Response != null) ex.Response.Close(); }
                catch (Exception) { /* Never infer a successful change from a missing response. */ }
                RunForService(generation, () =>
                {
                    _pluginQueryGeneration = -1;
                    foreach (var row in _pluginRows.Values)
                    {
                        row.Busy = row.Pending = false;
                        row.Enabled = null;
                        row.Bundle = null;
                        Dictionary<string, object> state;
                        object bundle, enabled;
                        if (states.TryGetValue(row.Id, out state) && state.TryGetValue("bundle", out bundle) &&
                            bundle is string && state.TryGetValue("enabled", out enabled) && enabled is bool)
                        {
                            row.Bundle = (string)bundle;
                            row.Enabled = (bool)enabled;
                        }
                    }
                    RefreshPluginMenu();
                    if (target == null) return;
                    if (!ok || target.Bundle != (string)data["bundle"] || target.Enabled != (bool)data["enabled"])
                        ShowLocalToast("warning", target.Name + "未确认切换", "请在 DSH 插件管理中核对状态。");
                    else if (restart)
                        ShowLocalToast("warning", target.Name + "已保存", "DSH 提示此次更改需要重启服务后生效。");
                });
            });
        }

        private void RefreshPluginMenu()
        {
            if (_activePopup != null && _activePopup.PluginMenu != null) _activePopup.PluginMenu.RefreshSwitches();
        }
    }
}
