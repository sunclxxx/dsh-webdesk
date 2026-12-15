using System;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace DshWebDesk
{
    // Compiled only into the disposable service probe. The popup stays off screen.
    internal sealed partial class TrayAppContext
    {
        private bool _probedPlugins;

        private async void ProbeTrayPlugins()
        {
            if (_probedPlugins) return;
            _probedPlugins = true;
            var items = WebDeskTrayPopup.CreateMenu(false, false, null, null, null, null);
            using (var popup = new WebDeskTrayPopup(items, false, 1f))
            {
                try
                {
                    _activePopup = popup;
                    LoadTrayPlugins();
                    var entry = items.Single(i => i.IconKind == "plugins");
                    if (popup.Width != 216 || popup.Height != 259)
                        throw new Exception("unexpected idle tray size " + popup.Size);
                    if (items.Any(i => i.Plugin != null) || _pluginRows.Values.Any(r => r.Busy || r.Enabled.HasValue))
                        throw new Exception("plugin controls loaded before expansion");
                    var move = typeof(WebDeskTrayPopup).GetMethod("OnMouseMove",
                        System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
                    move.Invoke(popup, new object[] { new MouseEventArgs(MouseButtons.None, 0, 10, entry.Bounds.Top + 8, 0) });
                    for (int i = 0; i < 40 && popup.PluginMenu == null; i++) await Task.Delay(50);
                    var menu = popup.PluginMenu;
                    if (menu == null) throw new Exception("hover did not expand");
                    var rows = menu.Items.Where(i => i.Plugin != null && i.Switch).ToArray();
                    if (rows.Length != 2) throw new Exception("missing shortcut");
                    var flags = System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic;
                    Action<MouseEventArgs> clickSwitch = e =>
                    {
                        foreach (string method in new[] { "OnMouseDown", "OnMouseUp" })
                            typeof(WebDeskTrayPopup).GetMethod(method, flags).Invoke(menu, new object[] { e });
                    };
                    for (int step = 0; step < 3; step++)
                    {
                        foreach (var row in rows)
                        {
                            for (int i = 0; i < 300 && rows.Any(r => r.Plugin.Busy); i++) await Task.Delay(50);
                            bool expected = step != 1;
                            if (row.Plugin.Enabled != expected || !row.CanClick)
                                throw new Exception(row.Plugin.Id + " step " + step + " " + row.Plugin.Bundle);
                            if (step == 2) continue;
                            var click = new MouseEventArgs(MouseButtons.Left, 1, row.Bounds.Right - 15, row.Bounds.Top + 10, 0);
                            clickSwitch(click);
                            if (row.CanClick || !row.Plugin.Busy) throw new Exception("not locked during switch");
                            clickSwitch(click);
                        }
                        if (_mainWindow != null || _activePopup != popup || popup.IsDisposed || popup.PluginMenu != menu || menu.IsDisposed)
                            throw new Exception("unexpected window change");
                    }
                    WriteLog("[PROBE] tray plugins OK");
                }
                catch (Exception ex) { WriteLog("[PROBE] tray plugins " + ex.Message); return; }
                finally { _activePopup = null; }
            }
            try { await ProbeFrontendRelease(); }
            catch (Exception ex) { WriteLog("[PROBE] frontend failed " + ex.Message); }
            finally { _activePopup = null; }
        }

        private static async Task WaitFor(Func<bool> ready, string failure)
        {
            for (int i = 0; i < 240; i++)
            {
                if (ready()) return;
                await Task.Delay(50);
            }
            throw new Exception(failure);
        }

        private static bool ProcessEnded(int id)
        {
            try { using (var process = Process.GetProcessById(id)) return process.HasExited; }
            catch (ArgumentException) { return true; }
        }

        private async Task CheckReleased(int[] ids)
        {
            if (ids.Length == 0) throw new Exception("No browser PIDs observed");
            await WaitFor(() => !HasFrontend && !_sampling && _memory != null &&
                _memory.Browser == 0 && _memory.Service > 0 && ids.All(ProcessEnded), "WebViews not released");
            if (CreateTrayMenu().Single(i => i.IconKind == "hibernate").CanClick)
                throw new Exception("Release stayed enabled without windows");
        }

        private async Task ProbeFrontendRelease()
        {
            OpenTraySettings(ManagePlugins);
            var editor = _pluginWindow;
            await WaitFor(() => editor.CurrentPageUrl != null, "Settings did not open");
            editor.Hide();
            editor.Show();
            await Task.Delay(100);
            if (editor.IsDisposed || !editor.Visible) throw new Exception("Transient hide lost editor");
            var ids = editor.BrowserPids();
            editor.Hide();
            await CheckReleased(ids);
            WriteLog("[PROBE] hidden editor released");

            // Close the main window in the same UI turn, before the queued
            // visibility check can run on the hidden settings window.
            ShowOrRestoreMainWindow();
            await WaitFor(() => _mainWindow.CurrentPageUrl != null, "Main did not open for hidden editor");
            OpenTraySettings(ManagePlugins);
            editor = _pluginWindow;
            await WaitFor(() => editor.CurrentPageUrl != null, "Second editor did not open");
            ids = _mainWindow.BrowserPids().Union(editor.BrowserPids()).ToArray();
            editor.Hide();
            _mainWindow.Close();
            if (!editor.IsDisposed) throw new Exception("Main close left a hidden editor");
            await CheckReleased(ids);

            ShowOrRestoreMainWindow();
            await WaitFor(() => _mainWindow.CurrentPageUrl != null, "Main did not open");
            OpenTraySettings(ManagePlugins);
            editor = _pluginWindow;
            await WaitFor(() => editor.CurrentPageUrl != null, "Shared settings did not open");
            ids = editor.BrowserPids();
            var core = editor.Controls.OfType<Microsoft.Web.WebView2.WinForms.WebView2>().Single().CoreWebView2;
            await core.ExecuteScriptAsync("window.webdeskUnsavedDraft = 'pending'");
            _mainWindow.Close();
            if (HasMainWindow || _pluginWindow != editor || !editor.Visible || editor.IsDisposed)
                throw new Exception("Closing main lost visible editor");
            editor.WindowState = FormWindowState.Minimized;
            editor.CloseIfHiddenSettings();
            await Task.Delay(100);
            if (editor.IsDisposed || _pluginWindow != editor) throw new Exception("Minimize lost editor");
            editor.WindowState = FormWindowState.Normal;
            if (await core.ExecuteScriptAsync("window.webdeskUnsavedDraft === 'pending'") != "true")
                throw new Exception("Editor was reloaded");
            using (var popup = new WebDeskTrayPopup(CreateTrayMenu(), false, 1f))
            {
                _activePopup = popup;
                var release = popup.Items.Single(i => i.IconKind == "hibernate");
                if (!release.CanClick || release.Label != "休眠界面") throw new Exception("Settings-only release disabled");
                await WaitFor(() => _memory != null && _memory.Browser > 0, "Missing editor memory");
                RefreshMetrics();
                if (!popup.AccessibleName.Contains("插件设置已打开") || release.Secondary != "将关闭设置页")
                    throw new Exception("Wrong settings-only state");
                long before = _memory.Browser;
                SampleMemory(); // A pending read must not bring back the previous browser count.
                release.OnClick();
                await CheckReleased(ids);
                if (release.CanClick || release.Label != "界面已休眠" || release.Secondary != null ||
                    !popup.AccessibleName.Contains("前端已休眠"))
                    throw new Exception("Stale menu after hibernation");
                WriteLog("[PROBE] settings-only release OK " + ids.Length + " PIDs, " +
                    MemorySample.Format(before) + " -> " + MemorySample.Format(_memory.Browser));
                _activePopup = null;
            }

            ShowOrRestoreMainWindow();
            await WaitFor(() => _mainWindow.CurrentPageUrl != null, "Main did not reopen");
            OpenTraySettings(ManagePlugins);
            await WaitFor(() => _pluginWindow.CurrentPageUrl != null, "Settings did not reopen");
            ids = _mainWindow.BrowserPids().Union(_pluginWindow.BrowserPids()).ToArray();
            _settings.releaseOnClose = false;
            _mainWindow.Close();
            if (!HasMainWindow || _mainWindow.Visible || !HasPluginWindow) throw new Exception("Warm close was lost");
            WriteLog("[PROBE] ready for release signal");
            await CheckReleased(ids);
            WriteLog("[PROBE] frontend released");
        }
    }
}
