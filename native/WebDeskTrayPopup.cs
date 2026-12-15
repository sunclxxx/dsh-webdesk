using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Windows.Forms;

namespace DshWebDesk
{
    internal sealed class TrayTaskRow
    {
        public string SessionId, Title, Category;
        public bool Waiting;

        public static TrayTaskRow From(Dictionary<string, object> item, int number)
        {
            Func<string, string> text = key => item.ContainsKey(key) ? item[key] as string ?? "" : "";
            var kind = text("kind");
            var id = text("sessionId");
            var label = text("label");
            var badge = text("badge");
            var category = kind == "approval" ? "待审批" : kind == "plan" ? "审阅计划" :
                kind == "job" ? "后台作业" : kind == "running" ? "运行中" : "待回复";
            if (label.Length == 0) label = id.Length > 0 ? "会话 " + id.Substring(0, Math.Min(8, id.Length)) : "任务 " + number;
            return new TrayTaskRow { SessionId = id.Length <= 256 ? id : "",
                Title = label + (badge.Length > 0 ? " · " + badge : ""),
                Category = category, Waiting = kind != "job" && kind != "running" };
        }
    }

    internal sealed class TrayPopupItem
    {
        public string Kind; // "header" | "metrics" | "action" | "separator"
        public string IconKind;
        public string Label;
        public string Secondary;
        public TrayPluginRow Plugin;
        public bool Gear, Switch;
        public bool Enabled = true;
        public bool CanClick
        {
            get { return Enabled && (!Switch || (!Plugin.Busy && Plugin.Enabled.HasValue)); }
        }
        public bool IsDanger;
        public Color DotColor;
        public Action OnClick;
        public bool IsTask, KeepOpen;
        public Rectangle Bounds;
    }

    // Minimalist Win11 Tray Popup (replaces legacy WinForms ContextMenuStrip)
    internal sealed class WebDeskTrayPopup : Form
    {
        private const int CS_DROPSHADOW = 0x00020000;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int MenuWidth = 216, MinPluginWidth = 176;
        private const int PaddingX = 10, IconWidth = 15, IconGap = 7;
        private const int SwitchWidth = 46, GearWidth = 34;

        private readonly List<TrayPopupItem> _items;
        private readonly NeutralPalette _pal;
        private readonly float _dpi;
        private int _hoverIndex = -1;
        private bool _keyboard;
        private TrayPopupItem _pressed;
        internal TrayPopupItem CurrentItem
        {
            get { return _hoverIndex >= 0 && _hoverIndex < _items.Count ? _items[_hoverIndex] : null; }
        }
        private readonly WebDeskTrayPopup _parentMenu;
        private readonly List<TrayPluginRow> _pluginRows = new List<TrayPluginRow>();
        private int _pluginWidth;
        private Action<TrayPluginRow> _toggle;
        private Action _readPlugins;
        private ToolTip _switchTip;
        private TrayPluginRow _tipRow;
        private Action<string> _openSettings;
        private Action _manage;
        private bool _showList = true, _showProcesses = true;
        private int[] _columns = { 0, 1, 2 };
        private int _summaryHeight = 50;
        private TrayPopupItem _pluginEntry;
        private Timer _pluginDelay;
        private bool _opensLeft;
        internal WebDeskTrayPopup PluginMenu { get; private set; }
        internal IEnumerable<TrayPopupItem> Items { get { return _items; } }
        private string[] _readings = { "—", "—", "…" };
        private string[] _details = { "统计中", "", "", "" };
        private string _taskSummary = "会话与后台作业";

        public void UpdateMetrics(string status, string state, Color color, string tasks, int waiting,
            MemorySample memory, bool attached, int turns, int jobs)
        {
            var header = _items.Find(item => item.Kind == "header");
            if (header != null) { header.Label = status; header.Secondary = state; header.DotColor = color; }
            _readings[0] = tasks;
            _readings[1] = waiting.ToString();
            _taskSummary = tasks == "—" ? "正在等待任务状态" : string.Format("会话 {0}  ·  作业 {1}", turns, jobs);
            if (memory == null)
            {
                _readings[2] = "…";
                _details[0] = "统计中";
                _details[1] = _details[2] = _details[3] = "";
            }
            else
            {
                _readings[2] = (memory.Incomplete || attached ? "≥" : "") + MemorySample.Format(memory.Total);
                _details[0] = "后端  " + MemorySample.Format(memory.Service);
                _details[1] = attached ? "外部子进程未计入" : "子进程  " + MemorySample.Format(memory.Helpers);
                _details[2] = "前端  " + MemorySample.Format(memory.Browser);
                _details[3] = "托盘  " + MemorySample.Format(memory.Shell);
            }
            var labels = new List<string>();
            if (header != null) labels.Add(status + " " + state);
            foreach (var k in _columns) labels.Add(k == 0 ? _taskSummary : k == 1 ? "待处理 " + waiting : "内存 " + _readings[2]);
            if (_showProcesses) labels.AddRange(_details);
            AccessibleName = string.Join("  ", labels);
            Invalidate();
        }

        public WebDeskTrayPopup(List<TrayPopupItem> items, bool dark, float dpiOverride = 0f, WebDeskTrayPopup parentMenu = null)
        {
            _items = items;
            _parentMenu = parentMenu;
            _pal = new NeutralPalette(dark);
            _dpi = dpiOverride > 0f ? dpiOverride : NativeUi.GetDpiScaleForPoint(Cursor.Position);

            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            // WinForms activates a TopMost form while creating its handle. The flyout
            // inherits the owner's stacking order without taking the owner's focus.
            TopMost = parentMenu == null;
            DoubleBuffered = true;
            KeyPreview = true;
            BackColor = _pal.Surface;

            ComputeLayout();
        }

        private int S(int px) { return NativeUi.Scale(px, _dpi); }
        private int TextStartX { get { return S(PaddingX) + S(IconWidth) + S(IconGap); } }
        private Font CreateItemFont() { return new Font(NativeUi.UiFontName, 11.67f * _dpi, FontStyle.Regular, GraphicsUnit.Pixel); }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ClassStyle |= CS_DROPSHADOW;
                cp.ExStyle |= WS_EX_TOOLWINDOW;
                if (_parentMenu != null) cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
                return cp;
            }
        }

        // The root owns keyboard focus and closes both menus on outside activation.
        protected override bool ShowWithoutActivation { get { return _parentMenu != null; } }

        protected override void WndProc(ref Message m)
        {
            if (_parentMenu != null && m.Msg == 0x0021) // WM_MOUSEACTIVATE
            {
                m.Result = new IntPtr(3); // MA_NOACTIVATE: deliver the click without closing the root.
                return;
            }
            base.WndProc(ref m);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            NativeUi.ApplyPopupChrome(Handle, _pal.Dark, _pal.Border);
        }

        private static string ReleaseLabel(bool available)
        {
            return available ? "休眠界面" : "界面已休眠";
        }

        internal void SetReleaseState(bool available, bool includesSettings)
        {
            var item = _items.Find(i => i.IconKind == "hibernate");
            if (item == null) return;
            item.Secondary = includesSettings ? "将关闭设置页" : null;
            if (item.Enabled == available) return;
            item.Enabled = available;
            item.Label = ReleaseLabel(available);
            if (!available && _keyboard && CurrentItem == item) FocusBoundary(false);
        }

        public static List<TrayPopupItem> CreateMenu(bool hasWindow, bool attached,
            Action release, Action restart, Action log, Action exit)
        {
            return new List<TrayPopupItem> {
                new TrayPopupItem { Kind = "header" },
                new TrayPopupItem { Kind = "metrics" },
                new TrayPopupItem { Kind = "statsRule" },
                new TrayPopupItem { Kind = "action", IconKind = "hibernate", Label = ReleaseLabel(hasWindow), Enabled = hasWindow, OnClick = release },
                new TrayPopupItem { Kind = "action", IconKind = "restart", Label = attached ? "终端管理中" : "重启服务", Enabled = !attached, OnClick = restart },
                new TrayPopupItem { Kind = "action", IconKind = "log", Label = "运行日志", OnClick = log },
                new TrayPopupItem { Kind = "action", IconKind = "exit", Label = attached ? "断开并退出" : "退出", IsDanger = true, OnClick = exit }
            };
        }

        public void SetDisplay(TraySettings options)
        {
            int bottom = Bottom;
            _hoverIndex = -1;
            _showList = options.trayShowList;
            _showProcesses = options.trayShowProcesses;
            var columns = new List<int>();
            if (options.trayShowTasks) columns.Add(0);
            if (options.trayShowWaiting) columns.Add(1);
            if (options.trayShowMemory) columns.Add(2);
            _columns = columns.ToArray();
            _summaryHeight = options.trayShowTasks ? 50 : _columns.Length == 0 ? 0 : 34;
            _items.RemoveAll(i => i.Kind == "header" || i.Kind == "metrics" || i.Kind == "statsRule" || (!_showList && i.IsTask));
            int index = 0;
            if (options.trayShowStatus) _items.Insert(index++, new TrayPopupItem { Kind = "header" });
            if (_summaryHeight != 0 || _showProcesses) _items.Insert(index++, new TrayPopupItem { Kind = "metrics" });
            if (index > 0) _items.Insert(index, new TrayPopupItem { Kind = "statsRule" });
            UpdatePlacement(bottom);
        }

        public void SetPlugins(IEnumerable<TrayPluginRow> rows, Action<TrayPluginRow> toggle,
            Action<string> settings, Action read = null, Action manage = null)
        {
            int bottom = Bottom;
            ClosePlugins();
            _items.RemoveAll(i => i == _pluginEntry || i.Kind == "pluginRule");
            _pluginEntry = null;
            _pluginRows.Clear();
            _pluginRows.AddRange(rows);
            _toggle = toggle;
            _openSettings = settings;
            _readPlugins = read;
            _manage = manage;
            _hoverIndex = -1;
            int index = _items.FindIndex(i => i.Kind == "action" && !i.IsTask);
            if (index < 0) return;
            if (_pluginRows.Count > 0 || manage != null)
            {
                _pluginWidth = MeasurePluginWidth();
                _pluginEntry = new TrayPopupItem { Kind = "action", Label = "插件", IconKind = "plugins",
                    KeepOpen = true, OnClick = () => OpenPlugins(true) };
                _items.Insert(index, _pluginEntry);
                _items.Insert(index + 1, new TrayPopupItem { Kind = "pluginRule" });
            }
            UpdatePlacement(bottom);
        }

        // Measure all pages once so pagination never moves the switch or gear.
        private int MeasurePluginWidth()
        {
            int width = S(MinPluginWidth), limit = S(MenuWidth);
            if (_pluginRows.Count == 0) return width;
            int fixedWidth = TextStartX + S(PaddingX) + S(SwitchWidth) + S(GearWidth) + S(2);
            using (var g = Graphics.FromHwnd(IntPtr.Zero))
            using (var font = CreateItemFont())
            using (var format = StringFormat.GenericTypographic)
            {
                g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
                foreach (var row in _pluginRows)
                {
                    int label = (int)Math.Ceiling(g.MeasureString(row.Name, font, PointF.Empty, format).Width);
                    width = Math.Max(width, fixedWidth + label);
                    if (width >= limit) return limit;
                }
            }
            return width;
        }

        // Delay opening when passing over the row and allow diagonal travel to the flyout.
        private void SchedulePlugins(bool open)
        {
            if (_pluginEntry == null || IsDisposed || Disposing) return;
            if (open == (PluginMenu != null))
            {
                if (_pluginDelay != null) _pluginDelay.Stop();
                return;
            }
            if (_pluginDelay == null)
            {
                _pluginDelay = new Timer();
                _pluginDelay.Tick += (s, e) =>
                {
                    if (PluginMenu == null) OpenPlugins(false);
                    else if (Visible && (PluginMenu.Bounds.Contains(Cursor.Position) ||
                        _pluginEntry.Bounds.Contains(PointToClient(Cursor.Position)))) _pluginDelay.Stop();
                    else ClosePlugins();
                };
            }
            if (_pluginDelay.Enabled) return;
            _pluginDelay.Interval = open ? 120 : 280;
            _pluginDelay.Start();
        }

        // Only the switch target can change a setting. Name and gear open the page.
        private List<TrayPopupItem> PluginPage(int index)
        {
            // Reserve the footer and pagination before laying out high-DPI displays.
            int available = Screen.FromRectangle(Bounds).WorkingArea.Height - S(8 + 7 + 26 + 26);
            int pageSize = Math.Max(1, Math.Min(8, available / S(29)));
            int pages = (_pluginRows.Count + pageSize - 1) / pageSize;
            var items = new List<TrayPopupItem>();
            for (int i = index * pageSize; i < Math.Min(_pluginRows.Count, (index + 1) * pageSize); i++)
            {
                var row = _pluginRows[i];
                items.Add(new TrayPopupItem { Kind = "action", Plugin = row, Label = row.Name,
                    IconKind = "plugins", OnClick = () => _openSettings(row.Id) });
                items.Add(new TrayPopupItem { Kind = "action", Plugin = row,
                    Label = row.Name + "启停", Switch = true, KeepOpen = true, OnClick = () => _toggle(row) });
                items.Add(new TrayPopupItem { Kind = "action", Plugin = row, Gear = true,
                    Label = row.Name + "设置", IconKind = "gear", OnClick = () => _openSettings(row.Id) });
            }
            if (pages > 1) items.Add(new TrayPopupItem { Kind = "action", KeepOpen = true, Label = "下一页插件",
                Secondary = (index + 1) + " / " + pages, OnClick = () =>
                {
                    var menu = PluginMenu;
                    if (menu == null) return;
                    menu._items.Clear();
                    menu._items.AddRange(PluginPage((index + 1) % pages));
                    menu._hoverIndex = -1;
                    menu._tipRow = null;
                    menu.RefreshSwitches();
                    menu.ComputeLayout();
                    PositionPlugins(Screen.FromRectangle(Bounds).WorkingArea);
                    if (menu._keyboard) menu.FocusBoundary(false);
                    menu.Invalidate();
                } });
            if (_manage != null)
            {
                if (items.Count > 0) items.Add(new TrayPopupItem { Kind = "separator" });
                items.Add(new TrayPopupItem { Kind = "action", IconKind = "manage",
                    Label = _pluginRows.Count == 0 ? "添加插件…" : "管理插件…", OnClick = _manage });
            }
            return items;
        }

        internal void RefreshSwitches()
        {
            if (_tipRow != null && _switchTip == null)
                _switchTip = new ToolTip { ShowAlways = true, InitialDelay = 400 };
            if (_switchTip != null)
                _switchTip.SetToolTip(this, _tipRow == null ? null : _tipRow.Busy ? "正在同步 DSH 状态" :
                    !_tipRow.Enabled.HasValue ? "无法匹配可切换的插件包，请在管理插件中检查" :
                    (_tipRow.Enabled.Value ? "关闭 " : "启用 ") + _tipRow.Bundle);
            if (_keyboard && CurrentItem != null && CurrentItem.Switch) FocusItem(_hoverIndex);
            Invalidate();
        }

        internal void OpenPlugins(bool keyboard)
        {
            if (_pluginEntry == null || IsDisposed || Disposing) return;
            if (_pluginDelay != null) _pluginDelay.Stop();
            if (PluginMenu == null)
            {
                PluginMenu = new WebDeskTrayPopup(PluginPage(0), _pal.Dark, _dpi, this);
                PositionPlugins(Screen.FromRectangle(Bounds).WorkingArea);
                if (_pluginRows.Count > 0 && _readPlugins != null) _readPlugins();
                if (Visible) PluginMenu.Show(this);
                if (IsDisposed || PluginMenu == null) return;
                Invalidate();
            }
            if (keyboard)
            {
                PluginMenu.FocusBoundary(false);
            }
        }

        internal void ClosePlugins()
        {
            if (_pluginDelay != null) _pluginDelay.Stop();
            var menu = PluginMenu;
            if (menu == null) return;
            PluginMenu = null;
            menu.Dispose();
            Invalidate();
        }

        internal void PositionPlugins(Rectangle work)
        {
            if (_pluginEntry == null) return;
            int gap = S(2), left = Left - work.Left, right = work.Right - Right;
            _opensLeft = right < _pluginWidth + gap && left > right;
            if (PluginMenu == null) return;
            int x = _opensLeft ? Left - gap - PluginMenu.Width : Right + gap;
            int y = Top + _pluginEntry.Bounds.Top + (_pluginEntry.Bounds.Height - PluginMenu.Height) / 2;
            PluginMenu.Location = new Point(Math.Max(work.Left, Math.Min(x, work.Right - PluginMenu.Width)),
                Math.Max(work.Top, Math.Min(y, work.Bottom - PluginMenu.Height)));
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (_switchTip != null) { _switchTip.Dispose(); _switchTip = null; }
                if (_pluginDelay != null) { _pluginDelay.Dispose(); _pluginDelay = null; }
                if (PluginMenu != null) { PluginMenu.Dispose(); PluginMenu = null; }
            }
            base.Dispose(disposing);
        }

        private const int PageSize = 4;
        private int _taskPage;

        public void SetTasks(List<TrayTaskRow> rows, Action<TrayTaskRow> open)
        {
            int bottom = Bottom;
            var previous = CurrentItem;
            _items.RemoveAll(item => item.IsTask);
            _hoverIndex = -1;
            int first = _items.FindIndex(item => item.Kind == "action");
            if (first < 0) return;
            if (!_showList) { UpdatePlacement(bottom); return; }
            int fixedHeight = S(8 + 16 + 7 + 26);
            foreach (var item in _items) fixedHeight += item.Bounds.Height;
            var screen = Visible ? Screen.FromRectangle(Bounds) : Screen.FromPoint(Cursor.Position);
            int available = screen.WorkingArea.Height - fixedHeight;
            int pageSize = Math.Max(1, Math.Min(PageSize, available / S(26)));
            int pages = (rows.Count + pageSize - 1) / pageSize;
            if (_taskPage >= pages) _taskPage = 0;
            for (int i = _taskPage * pageSize; i < Math.Min(rows.Count, (_taskPage + 1) * pageSize); i++)
            {
                var row = rows[i];
                _items.Insert(first++, new TrayPopupItem { Kind = "action", IsTask = true,
                    IconKind = row.Waiting ? "waiting" : "task", Label = row.Title, Secondary = row.Category,
                    Enabled = row.SessionId.Length > 0, OnClick = () => open(row) });
            }
            if (pages > 1)
                _items.Insert(first++, new TrayPopupItem { Kind = "action", IsTask = true, KeepOpen = true,
                    Label = "下一页任务", Secondary = (_taskPage + 1) + " / " + pages,
                    OnClick = () => {
                        _taskPage = (_taskPage + 1) % pages;
                        SetTasks(rows, open);
                        if (_keyboard) FocusBoundary(false);
                    } });
            if (rows.Count > 0) _items.Insert(first, new TrayPopupItem { Kind = "separator", IsTask = true });
            if (previous != null && !previous.IsTask) _hoverIndex = _items.IndexOf(previous);
            UpdatePlacement(bottom);
        }

        private void UpdatePlacement(int bottom)
        {
            ComputeLayout();
            if (Visible)
            {
                var work = Screen.FromControl(this).WorkingArea;
                Top = Math.Max(work.Top + S(4), bottom - Height);
                PositionPlugins(work);
            }
            Invalidate();
        }

        private void ComputeLayout()
        {
            int width = _parentMenu == null ? S(MenuWidth) : _parentMenu._pluginWidth, y = S(4);
            foreach (var item in _items)
            {
                if (item.Plugin != null)
                {
                    int gear = width - S(GearWidth), split = gear - S(SwitchWidth);
                    int h = S(29);
                    item.Bounds = new Rectangle(item.Gear ? gear : item.Switch ? split : 0, y,
                        item.Gear ? width - gear : item.Switch ? gear - split : split, h);
                    if (item.Gear) y += h;
                }
                else
                {
                    int h = S(item.Kind == "header" ? 24 : item.Kind == "metrics" ? _summaryHeight + (_showProcesses ? 33 : 0) :
                        item.Kind == "action" ? 26 : 7);
                    item.Bounds = new Rectangle(0, y, width, h);
                    y += h;
                }
            }
            ClientSize = new Size(width, y + S(4));
        }

        internal Point LocationNearCursor(Point pt, Rectangle screen)
        {
            int margin = S(8);

            // Bias the menu left of the tray icon, leaving room for the flyout on the right.
            int x = pt.X - Width * 3 / 5;
            int y = pt.Y - Height - margin;

            if (x + Width > screen.Right - margin) x = screen.Right - Width - margin;
            if (x < screen.Left + margin) x = screen.Left + margin;
            if (y < screen.Top + margin) y = pt.Y + margin;
            if (y + Height > screen.Bottom - margin) y = screen.Bottom - Height - margin;

            return new Point(x, y);
        }

        public void ShowNearCursor()
        {
            var pt = Cursor.Position;
            var screen = Screen.FromPoint(pt).WorkingArea;
            Location = LocationNearCursor(pt, screen);
            PositionPlugins(screen);
            Show();
            Activate();
            NativeUi.SetForegroundWindow(Handle);
        }

        public void RenderToBitmap(Bitmap target, int simulatedHoverIndex)
        {
            _hoverIndex = simulatedHoverIndex;
            using (var g = Graphics.FromImage(target))
            {
                PaintContent(g, true);
            }
        }

        protected override void OnDeactivate(EventArgs e)
        {
            base.OnDeactivate(e);
            if (_parentMenu == null && !Disposing && !IsDisposed) Close();
        }

        protected override bool IsInputKey(Keys keyData)
        {
            var key = keyData & Keys.KeyCode;
            return key == Keys.Left || key == Keys.Right || key == Keys.Up || key == Keys.Down ||
                key == Keys.Home || key == Keys.End || key == Keys.Space || key == Keys.Tab ||
                key == Keys.Enter || key == Keys.Escape || base.IsInputKey(keyData);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (PluginMenu != null)
            {
                var menu = PluginMenu;
                var current = menu.CurrentItem;
                bool towardOwner = e.KeyCode == (_opensLeft ? Keys.Right : Keys.Left);
                bool nearEdge = current == null || (_opensLeft ?
                    current.Bounds.Right == menu.ClientSize.Width : current.Bounds.Left == 0);
                if (e.KeyCode == Keys.Escape || (towardOwner && nearEdge))
                {
                    ClosePlugins();
                    FocusItem(_items.IndexOf(_pluginEntry));
                    e.SuppressKeyPress = true;
                }
                else
                {
                    SchedulePlugins(true);
                    menu.OnKeyDown(e);
                }
                return;
            }
            if (_pluginDelay != null) _pluginDelay.Stop();
            if (_pluginEntry != null && CurrentItem == _pluginEntry &&
                (e.KeyCode == Keys.Right || (_opensLeft && e.KeyCode == Keys.Left)))
            {
                OpenPlugins(true);
                e.SuppressKeyPress = true;
                return;
            }
            if (e.KeyCode == Keys.Escape)
            {
                Close();
            }
            else if (e.KeyCode == Keys.Home || e.KeyCode == Keys.End)
            {
                FocusBoundary(e.KeyCode == Keys.End);
            }
            else if (e.KeyCode == Keys.Tab)
            {
                int delta = e.Shift ? -1 : 1;
                int start = CurrentItem != null ? _hoverIndex : (e.Shift ? 0 : -1);
                for (int step = 1; step <= _items.Count; step++)
                {
                    int i = (start + step * delta + _items.Count) % _items.Count;
                    if (_items[i].Kind != "action" || !_items[i].CanClick) continue;
                    FocusItem(i);
                    break;
                }
            }
            else if (e.KeyCode == Keys.Down || e.KeyCode == Keys.Right)
            {
                MoveFocus(1, e.KeyCode == Keys.Right);
            }
            else if (e.KeyCode == Keys.Up || e.KeyCode == Keys.Left)
            {
                MoveFocus(-1, e.KeyCode == Keys.Left);
            }
            else if ((e.KeyCode == Keys.Enter || e.KeyCode == Keys.Space) && CurrentItem != null)
            {
                TriggerItem(CurrentItem);
            }
            else return;
            e.SuppressKeyPress = true;
        }

        private void FocusBoundary(bool last)
        {
            Predicate<TrayPopupItem> enabled = i => i.Kind == "action" && i.CanClick;
            FocusItem(last ? _items.FindLastIndex(enabled) : _items.FindIndex(enabled));
        }

        private void FocusItem(int index)
        {
            _keyboard = true;
            _hoverIndex = index;
            var item = CurrentItem;
            AccessibleDescription = item == null ? null : item.Switch
                ? item.Plugin.Name + (item.Plugin.Busy ? " 正在同步" : !item.Plugin.Enabled.HasValue ? " 开关不可用" :
                    " · " + item.Plugin.Bundle + (item.Plugin.Enabled.Value ? " 已开启" : " 已关闭"))
                : item.Label;
            Invalidate();
        }

        private void MoveFocus(int delta, bool horizontal)
        {
            int count = _items.Count;
            if (count == 0) return;
            var current = CurrentItem;
            int start = current != null ? _hoverIndex : (delta < 0 ? 0 : -1);
            int next = -1;
            for (int step = 1; step <= count; step++)
            {
                int idx = (start + delta * step + count * 2) % count;
                var item = _items[idx];
                if (item.Kind != "action" || !item.CanClick) continue;
                if (current == null) { next = idx; break; }
                if (horizontal)
                {
                    if (item.Bounds.Top == current.Bounds.Top &&
                        Math.Sign(item.Bounds.Left - current.Bounds.Left) == delta) next = idx;
                    break;
                }
                // Keep the same column unless only one action is available on the next row.
                if (item.Bounds.Top == current.Bounds.Top) continue;
                if (next >= 0 && item.Bounds.Top != _items[next].Bounds.Top) break;
                next = idx;
                if (item.Switch == current.Switch && item.Gear == current.Gear) break;
            }
            if (next < 0) return;
            FocusItem(next);
        }

        private int HitAction(Point point)
        {
            return _items.FindIndex(i => i.Kind == "action" && i.CanClick && i.Bounds.Contains(point));
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (_parentMenu != null)
            {
                var hit = _items.Find(i => i.Switch && i.Bounds.Contains(e.Location));
                if (_tipRow != (hit == null ? null : hit.Plugin))
                {
                    _tipRow = hit == null ? null : hit.Plugin;
                    RefreshSwitches();
                }
            }
            int next = HitAction(e.Location);
            if (_parentMenu != null) _parentMenu.SchedulePlugins(true);
            else SchedulePlugins(next >= 0 && _items[next] == _pluginEntry);
            if (next != _hoverIndex || _keyboard)
            {
                _keyboard = false;
                AccessibleDescription = null;
                _hoverIndex = next;
                Cursor = next >= 0 ? Cursors.Hand : Cursors.Default;
                Invalidate();
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (_tipRow != null) { _tipRow = null; RefreshSwitches(); }
            (_parentMenu ?? this).SchedulePlugins(false);
            if (_hoverIndex != -1)
            {
                _hoverIndex = -1;
                Cursor = Cursors.Default;
                Invalidate();
            }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            int index = HitAction(e.Location);
            _keyboard = false;
            _hoverIndex = index;
            _pressed = CurrentItem;
            Invalidate();
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left) return;
            var pressed = _pressed;
            _pressed = null;
            Invalidate();
            // Live task updates may replace or move a row between press and release.
            int index = HitAction(e.Location);
            if (index >= 0 && _items[index] == pressed) TriggerItem(pressed);
        }

        protected override void OnMouseCaptureChanged(EventArgs e)
        {
            base.OnMouseCaptureChanged(e);
            if (!Capture && _pressed != null) { _pressed = null; Invalidate(); }
        }

        private void TriggerItem(TrayPopupItem item)
        {
            if (!item.CanClick) return;
            var cb = item.OnClick;
            if (_parentMenu != null) _parentMenu.SchedulePlugins(true);
            if (!item.KeepOpen) (_parentMenu ?? this).Close();
            if (cb != null) cb();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            PaintContent(e.Graphics, false);
        }

        private void PaintContent(Graphics g, bool drawPreviewBorder)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

            using (var bg = new SolidBrush(_pal.Surface))
            {
                g.FillRectangle(bg, 0, 0, ClientSize.Width, ClientSize.Height);
            }

            int padX = S(PaddingX);
            int textStartX = TextStartX;
            float iconCenterX = padX + S(IconWidth) / 2f;

            using (var headerFont = new Font(NativeUi.UiFontName, 10.67f * _dpi, FontStyle.Regular, GraphicsUnit.Pixel))
            using (var itemFont = CreateItemFont())
            using (var secFont = new Font(NativeUi.UiFontName, 10.67f * _dpi, FontStyle.Regular, GraphicsUnit.Pixel))
            {
                for (int i = 0; i < _items.Count; i++)
                {
                    var item = _items[i];
                    var r = item.Bounds;

                    if (item.Kind == "separator" || item.Kind == "pluginRule" || item.Kind == "statsRule")
                    {
                        int sy = r.Y + r.Height / 2;
                        using (var pen = new Pen(_pal.Separator, 1f))
                        {
                            g.DrawLine(pen, padX, sy, ClientSize.Width - padX, sy);
                        }
                        continue;
                    }

                    if (item.Kind == "metrics")
                    {
                        var captions = new[] { "运行任务", "待处理", "私有内存" };
                        int w = r.Width - 2 * padX;
                        // Align the last summary column with the right-hand process readings.
                        int split = w / 2 + S(4);
                        using (var valueFont = new Font(NativeUi.UiFontName, 14f * _dpi, FontStyle.Bold, GraphicsUnit.Pixel))
                        {
                            int x = padX;
                            for (int column = 0; column < _columns.Length; column++)
                            {
                                int k = _columns[column];
                                int right = column == _columns.Length - 1 ? r.Right - padX :
                                    padX + (_columns.Length == 3 && column == 0 ? S(55) : split);
                                int width = right - x;
                                NativeUi.DrawTextClean(g, captions[k], secFont, new RectangleF(x, r.Y, width, S(15)),
                                    _pal.TextSecondary, StringAlignment.Near, StringAlignment.Center, true);
                                var tint = k == 1 && _readings[k] != "0" ? (_pal.Dark ? Color.FromArgb(255, 190, 96) : Color.FromArgb(171, 92, 8)) : _pal.TextPrimary;
                                NativeUi.DrawTextClean(g, _readings[k], valueFont, new RectangleF(x, r.Y + S(15), width, S(19)),
                                    tint, StringAlignment.Near, StringAlignment.Center, true);
                                x = right;
                            }
                        }
                        if (_summaryHeight == 50) NativeUi.DrawTextClean(g, _taskSummary, secFont, new RectangleF(padX, r.Y + S(34), w, S(15)),
                            _pal.TextMuted, StringAlignment.Near, StringAlignment.Center, true);
                        if (_showProcesses) for (int k = 0; k < 4; k++)
                        {
                            var area = new RectangleF(padX + k % 2 * split, r.Y + S(_summaryHeight + 16 * (k / 2)), w - split, S(16));
                            NativeUi.DrawTextClean(g, _details[k], secFont, area, _pal.TextSecondary,
                                StringAlignment.Near, StringAlignment.Center, true);
                        }
                        continue;
                    }
                    if (item.Kind == "header")
                    {
                        int textX = padX;
                        if (item.DotColor != Color.Empty)
                        {
                            float dotSz = Math.Max(5.5f, 6.2f * _dpi);
                            float dotX = iconCenterX - dotSz / 2f;
                            float dotY = r.Y + (r.Height - dotSz) / 2f;
                            using (var dotBrush = new SolidBrush(item.DotColor))
                            {
                                g.FillEllipse(dotBrush, dotX, dotY, dotSz, dotSz);
                            }
                            using (var dotRing = new Pen(Color.FromArgb(_pal.Dark ? 56 : 40, item.DotColor), 1f))
                            {
                                g.DrawEllipse(dotRing, dotX, dotY, dotSz, dotSz);
                            }
                            textX = textStartX;
                        }

                        int secReserve = 0;
                        if (!string.IsNullOrEmpty(item.Secondary))
                        {
                            int secW = (int)Math.Ceiling(g.MeasureString(item.Secondary, headerFont, r.Width, StringFormat.GenericTypographic).Width);
                            secReserve = Math.Min(r.Width / 2, secW + S(8));
                            var rightRect = new RectangleF(r.Right - padX - secReserve, r.Y, secReserve, r.Height);
                            NativeUi.DrawTextClean(g, item.Secondary, headerFont, rightRect, _pal.TextMuted,
                                StringAlignment.Far, StringAlignment.Center, true);
                        }

                        var leftRect = new RectangleF(textX, r.Y, Math.Max(0, r.Width - textX - padX - secReserve), r.Height);
                        NativeUi.DrawTextClean(g, item.Label ?? "", headerFont, leftRect, _pal.TextMuted,
                            StringAlignment.Near, StringAlignment.Center, true);
                        continue;
                    }

                    // Action row: inset rounded hover pill
                    bool isHovered = (i == _hoverIndex && item.CanClick) ||
                        (item == _pluginEntry && PluginMenu != null);
                    if (isHovered)
                    {
                        var pillRect = new RectangleF(r.X + S(3), r.Y + S(1), r.Width - S(6), r.Height - S(2));
                        using (var hoverPath = NativeUi.CreateRoundedRectPath(pillRect, S(5)))
                        using (var hoverBrush = new SolidBrush(item == _pressed ? _pal.Border : _pal.HoverBg))
                        {
                            g.FillPath(hoverBrush, hoverPath);
                            if (_keyboard && item == CurrentItem &&
                                (PluginMenu == null || PluginMenu.CurrentItem == null))
                                using (var outline = new Pen(_pal.TextSecondary, Math.Max(1f, _dpi)))
                                    g.DrawPath(outline, hoverPath);
                        }
                    }

                    Color fg = !item.Enabled
                        ? _pal.TextMuted
                        : (item.IsDanger ? _pal.DangerFg : _pal.TextPrimary);

                    Color iconColor = !item.Enabled
                        ? Color.FromArgb(_pal.Dark ? 110 : 120, _pal.TextMuted)
                        : (item.IsDanger
                            ? _pal.DangerFg
                            : (isHovered ? _pal.TextPrimary : _pal.TextSecondary));

                    float cy = r.Y + r.Height / 2f;
                    if (item.Gear)
                    {
                        DrawMenuIcon(g, "gear", r.X + r.Width / 2f, cy, item.CanClick ? iconColor : _pal.TextMuted);
                        continue;
                    }
                    if (!string.IsNullOrEmpty(item.IconKind))
                        DrawMenuIcon(g, item.IconKind, r.X + iconCenterX, cy, iconColor);

                    int rightReserve = 0;
                    if (item == _pluginEntry)
                    {
                        rightReserve = S(14);
                        float x = r.Right - padX - S(5), dx = (_opensLeft ? -1 : 1) * 1.7f * _dpi;
                        using (var pen = new Pen(iconColor, Math.Max(1.1f, 1.25f * _dpi)))
                            g.DrawLines(pen, new[] { new PointF(x - dx, cy - 3.5f * _dpi),
                                new PointF(x + dx, cy), new PointF(x - dx, cy + 3.5f * _dpi) });
                    }
                    else if (item.Switch)
                    {
                        DrawSwitch(g, r.X + (r.Width + S(28)) / 2, cy, item.Plugin);
                        continue;
                    }
                    else if (!string.IsNullOrEmpty(item.Secondary))
                    {
                        int secW = (int)Math.Ceiling(g.MeasureString(item.Secondary, secFont, r.Width, StringFormat.GenericTypographic).Width);
                        rightReserve = Math.Min(r.Width / 2, secW + S(8));
                        var secRect = new RectangleF(r.Right - padX - rightReserve, r.Y, rightReserve, r.Height);
                        NativeUi.DrawTextClean(g, item.Secondary, secFont, secRect,
                            item.Enabled ? _pal.TextSecondary : _pal.TextMuted,
                            StringAlignment.Far, StringAlignment.Center, true);
                    }

                    int labelX = r.X + (!string.IsNullOrEmpty(item.IconKind) ? textStartX : padX);
                    var labelRect = new RectangleF(labelX, r.Y, Math.Max(0, r.Right - labelX - padX - rightReserve), r.Height);
                    NativeUi.DrawTextClean(g, item.Label ?? "", itemFont, labelRect, fg,
                        StringAlignment.Near, StringAlignment.Center, true);
                }
            }

            if (drawPreviewBorder)
            {
                using (var pen = new Pen(_pal.Border, 1f))
                {
                    g.DrawRectangle(pen, 0, 0, ClientSize.Width - 1, ClientSize.Height - 1);
                }
            }
        }

        private void DrawSwitch(Graphics g, int right, float cy, TrayPluginRow row)
        {
            float w = S(28), h = S(16), inset = 2f * _dpi;
            var bounds = new RectangleF(right - w, cy - h / 2, w, h);
            if (!row.Enabled.HasValue || row.Pending)
            {
                using (var shape = NativeUi.CreateRoundedRectPath(bounds, h / 2))
                using (var brush = new SolidBrush(_pal.Border))
                using (var marker = new SolidBrush(_pal.TextSecondary))
                {
                    g.FillPath(brush, shape);
                    float cx = right - w / 2;
                    if (row.Pending) for (int i = -1; i <= 1; i++)
                        g.FillEllipse(marker, cx + i * S(5) - _dpi, cy - _dpi, 2 * _dpi, 2 * _dpi);
                    else g.FillRectangle(marker, cx - S(4), cy - _dpi, S(8), 2 * _dpi);
                }
                return;
            }
            bool enabled = row.Enabled.Value;
            var track = enabled ? _pal.TextPrimary : (_pal.Dark ? Color.FromArgb(96, 96, 104) : Color.FromArgb(174, 174, 182));
            using (var shape = NativeUi.CreateRoundedRectPath(bounds, h / 2))
            using (var brush = new SolidBrush(track))
                g.FillPath(brush, shape);
            using (var dot = new SolidBrush(_pal.Dark && enabled ? _pal.Surface : Color.White))
                g.FillEllipse(dot, (enabled ? right - h : right - w) + inset, bounds.Y + inset, h - 2 * inset, h - 2 * inset);
        }

        private void DrawMenuIcon(Graphics g, string kind, float cx, float cy, Color color)
        {
            float u = _dpi;
            float stroke = Math.Max(1.15f, 1.25f * u);
            using (var pen = new Pen(color, stroke))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                pen.LineJoin = LineJoin.Round;

                if (kind == "manage")
                {
                    g.DrawLine(pen, cx - 5*u, cy, cx + 5*u, cy);
                    g.DrawLine(pen, cx, cy - 5*u, cx, cy + 5*u);
                }
                else if (kind == "plugins")
                {
                    for (int i = 0; i < 4; i++)
                    {
                        float x = cx + (i % 2 == 0 ? -5.3f : 1.1f) * u;
                        float y = cy + (i < 2 ? -5.3f : 1.1f) * u;
                        using (var box = NativeUi.CreateRoundedRectPath(new RectangleF(x, y, 4.2f * u, 4.2f * u), u))
                            g.DrawPath(pen, box);
                    }
                }
                else if (kind == "gear")
                {
                    var points = new PointF[32];
                    for (int p = 0; p < points.Length; p++)
                    {
                        double a = (p + 0.5) * Math.PI / 16;
                        float radius = (p % 4 < 2 ? 6.2f : 4.9f) * u;
                        points[p] = new PointF(cx + (float)Math.Cos(a) * radius, cy + (float)Math.Sin(a) * radius);
                    }
                    g.DrawPolygon(pen, points);
                    g.DrawEllipse(pen, cx - 2 * u, cy - 2 * u, 4 * u, 4 * u);
                }
                else if (kind == "waiting" || kind == "task")
                {
                    pen.Color = kind == "waiting" ? Color.FromArgb(224, 146, 30) : Color.FromArgb(46, 151, 218);
                    g.DrawEllipse(pen, cx - 4.6f * u, cy - 4.6f * u, 9.2f * u, 9.2f * u);
                    g.DrawLine(pen, cx, cy - 2.5f * u, cx, cy);
                    g.DrawLine(pen, cx, cy, cx + 2f * u, cy + 1.3f * u);
                }
                else if (kind == "hibernate")
                {
                    var pts = new[]
                    {
                        new PointF(cx + 0.9f * u, cy - 5.3f * u),
                        new PointF(cx - 4.1f * u, cy + 0.5f * u),
                        new PointF(cx - 0.3f * u, cy + 0.5f * u),
                        new PointF(cx - 0.9f * u, cy + 5.3f * u),
                        new PointF(cx + 4.1f * u, cy - 0.5f * u),
                        new PointF(cx + 0.3f * u, cy - 0.5f * u)
                    };
                    g.DrawPolygon(pen, pts);
                }
                else if (kind == "log")
                {
                    var rect = new RectangleF(cx - 4.4f * u, cy - 5.2f * u, 8.8f * u, 10.4f * u);
                    using (var path = NativeUi.CreateRoundedRectPath(rect, 1.8f * u))
                    {
                        g.DrawPath(pen, path);
                    }
                    float lx = cx - 2.1f * u;
                    float rx = cx + 2.1f * u;
                    g.DrawLine(pen, lx, cy - 2.1f * u, rx, cy - 2.1f * u);
                    g.DrawLine(pen, lx, cy + 0.1f * u, rx, cy + 0.1f * u);
                    g.DrawLine(pen, lx, cy + 2.3f * u, cx + 0.9f * u, cy + 2.3f * u);
                }
                else if (kind == "restart")
                {
                    float rad = 4.8f * u;
                    var arcRect = new RectangleF(cx - rad, cy - rad, rad * 2f, rad * 2f);
                    g.DrawArc(pen, arcRect, 0f, 305f);

                    double tipAngle = -55.0 * Math.PI / 180.0;
                    float tipX = cx + (float)(rad * Math.Cos(tipAngle));
                    float tipY = cy + (float)(rad * Math.Sin(tipAngle));
                    double tang = tipAngle + Math.PI / 2.0;
                    float arm = 2.6f * u;
                    double w1 = tang + Math.PI - 0.72;
                    double w2 = tang + Math.PI + 0.72;
                    g.DrawLines(pen, new[]
                    {
                        new PointF(tipX + (float)(arm * Math.Cos(w1)), tipY + (float)(arm * Math.Sin(w1))),
                        new PointF(tipX, tipY),
                        new PointF(tipX + (float)(arm * Math.Cos(w2)), tipY + (float)(arm * Math.Sin(w2)))
                    });
                }
                else if (kind == "exit")
                {
                    float rad = 4.8f * u;
                    var arcRect = new RectangleF(cx - rad, cy - rad, rad * 2f, rad * 2f);
                    g.DrawArc(pen, arcRect, -55f, 290f);
                    g.DrawLine(pen, cx, cy - 5.4f * u, cx, cy - 0.8f * u);
                }
            }
        }
    }
}
