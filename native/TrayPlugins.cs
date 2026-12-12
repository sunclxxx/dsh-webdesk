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
        public bool Busy;
        public string FieldLabel;
        public string Status;
        public readonly string Field;
        public int Revision;
        public bool HasSwitch { get { return !string.IsNullOrEmpty(Field); } }

        public TrayPluginRow(string id, string label, string field = null)
        {
            Id = id;
            Name = label ?? id;
            Field = field;
        }
    }

    internal sealed partial class TrayAppContext
    {
        // Keep one operation per plugin, even across closing and reopening the popup.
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
                string field, label = _settings.TrayPageLabels[id];
                _settings.TrayFields.TryGetValue(id, out field);
                TrayPluginRow row;
                if (!_pluginRows.TryGetValue(id, out row) || row.Name != label || row.Field != field)
                    _pluginRows[id] = row = new TrayPluginRow(id, label, field);
                rows.Add(row);
            }
            _activePopup.SetPlugins(rows, ToggleTrayPlugin, OpenTraySettings,
                row => { if (!row.Busy) QueryPlugin(row, null); },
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
            if (!row.HasSwitch || !_isReady || row.Busy || !row.Enabled.HasValue || Array.IndexOf(_settings.trayPlugins, row.Id) < 0) return;
            QueryPlugin(row, !row.Enabled.Value);
        }

        private void QueryPlugin(TrayPluginRow row, bool? target)
        {
            string field;
            if (!_settings.trayShowPlugins || !_settings.TrayFields.TryGetValue(row.Id, out field) ||
                field != row.Field || _serviceUri == null || !_serviceUri.IsLoopback || string.IsNullOrEmpty(_ipcSecret))
            {
                row.Enabled = null;
                row.Status = "不可用";
                return;
            }
            var endpoint = new Uri(_serviceUri, "/dsh-webdesk/api/tray-plugin");
            var generation = _dshGeneration;
            var secret = _ipcSecret;
            var revision = row.Revision;
            row.Busy = true;
            row.Status = target.HasValue ? (target.Value ? "开启中" : "关闭中") : "读取中";
            if (_activePopup != null && _activePopup.PluginMenu != null) _activePopup.PluginMenu.Invalidate();
            ThreadPool.QueueUserWorkItem(_ =>
            {
                bool? actual = null;
                bool missing = false;
                int actualRevision = 0;
                string label = null;
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create(endpoint);
                    req.Method = "POST";
                    req.Proxy = null;
                    req.AllowAutoRedirect = false;
                    req.ContentType = "application/json; charset=utf-8";
                    req.Headers["X-Dsh-WebDesk-Secret"] = secret;
                    req.Timeout = req.ReadWriteTimeout = target.HasValue ? 36000 : 12000;
                    var json = new JavaScriptSerializer { MaxJsonLength = 1024 };
                    var data = new Dictionary<string, object> { { "id", row.Id }, { "field", row.Field }, { "revision", revision } };
                    if (target.HasValue) data["enabled"] = target.Value;
                    var bytes = Encoding.UTF8.GetBytes(json.Serialize(data));
                    req.ContentLength = bytes.Length;
                    using (var stream = req.GetRequestStream()) stream.Write(bytes, 0, bytes.Length);
                    using (var res = (HttpWebResponse)req.GetResponse())
                    using (var reader = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                    {
                        var buffer = new char[1025];
                        int length = reader.ReadBlock(buffer, 0, buffer.Length);
                        var result = json.Deserialize<Dictionary<string, object>>(new string(buffer, 0, length));
                        object value;
                        object version;
                        if (result.TryGetValue("ok", out value) && true.Equals(value) &&
                            result.TryGetValue("revision", out version) && version is int &&
                            result.TryGetValue("enabled", out value) && value is bool)
                        {
                            actual = (bool)value;
                            actualRevision = (int)version;
                            if (result.TryGetValue("label", out value)) label = value as string;
                        }
                        else missing = result.TryGetValue("reason", out value) && "missing".Equals(value);
                    }
                }
                catch (WebException ex) { if (ex.Response != null) ex.Response.Close(); }
                catch (Exception) { /* A malformed response is not a confirmed change. */ }
                RunForService(generation, () =>
                {
                    TrayPluginRow current;
                    if (!_pluginRows.TryGetValue(row.Id, out current) || current != row) return;
                    row.Busy = false;
                    row.Revision = actualRevision;
                    row.Enabled = actual;
                    row.FieldLabel = label;
                    row.Status = actual.HasValue ? "" : (missing ? "未加载" : "不可用");
                    if (_activePopup != null && _activePopup.PluginMenu != null) _activePopup.PluginMenu.Invalidate();
                    if (target.HasValue && actual != target)
                    {
                        ShowLocalToast("warning", row.Name + "未确认切换", "请在插件设置中核对当前状态。");
                        if (!missing && _activePopup != null && _activePopup.PluginMenu != null) QueryPlugin(row, null);
                    }
                });
            });
        }
    }
}
