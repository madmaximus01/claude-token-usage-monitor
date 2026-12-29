// The one-file "Claude Token Usage Monitor.exe": holds the whole program as one packed resource. The first start of a version unpacks it to
// %USERPROFILE%\.cache\claude-usage\program\<version>; then the program there is started. Built by build.mjs with the C# compiler of Windows.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

static class ClaudeTokenUsageMonitor
{
    const string Program = "Claude Token Usage Monitor.exe";
    static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".cache", "claude-usage", "program");

    [STAThread]
    static int Main()
    {
        try
        {
            string dir = Path.Combine(Root, "@VERSION@");
            if (!File.Exists(Path.Combine(dir, Program))) Unpack(dir);
            ProcessStartInfo p = new ProcessStartInfo(Path.Combine(dir, Program)) { WorkingDirectory = dir, UseShellExecute = false };
            p.EnvironmentVariables["CLAUDE_USAGE_EXE"] = Assembly.GetExecutingAssembly().Location;
            Process run = Process.Start(p);
            if (Environment.GetEnvironmentVariable("CLAUDE_USAGE_SELFTEST") != null) { run.WaitForExit(); return run.ExitCode; }
            return 0;
        }
        catch (Exception e)
        {
            string test = Environment.GetEnvironmentVariable("CLAUDE_USAGE_SELFTEST");
            if (test != null) { File.WriteAllText(test + ".error.txt", e.ToString()); return 1; }   // a test shows nothing on the screen
            MessageBox.Show("Claude Token Usage Monitor could not start: " + e.Message, "Claude Token Usage Monitor", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static void Unpack(string dir)
    {
        Exception wrong = null;
        int done = 0, all = 1;
        Thread work = new Thread(delegate()
        {
            try
            {
                Directory.CreateDirectory(Root);
                string temp = Path.Combine(Root, "unpacking-" + Guid.NewGuid().ToString("N"));
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
                using (ZipArchive z = new ZipArchive(s, ZipArchiveMode.Read))
                {
                    all = z.Entries.Count;
                    foreach (ZipArchiveEntry e in z.Entries)
                    {
                        string to = Path.Combine(temp, e.FullName.Replace('/', '\\'));
                        Directory.CreateDirectory(Path.GetDirectoryName(to));
                        if (e.Name.Length > 0) e.ExtractToFile(to);        // ("locales/": a folder's own entry)
                        done++;
                    }
                }
                for (int i = 0; ; i++)                                 // (a virus scanner may hold a new file for a moment)
                    try { Directory.Move(temp, dir); break; }           // whole or not at all
                    catch (IOException) { if (File.Exists(Path.Combine(dir, Program))) { Directory.Delete(temp, true); break; } if (i > 20) throw; Thread.Sleep(250); }
                foreach (string old in Directory.GetDirectories(Root))   // this program's own earlier versions
                    if (old != dir) try { Directory.Delete(old, true); } catch (Exception) { }   // still open: next time
            }
            catch (Exception e) { wrong = e; }
        });
        work.Start();
        if (Environment.GetEnvironmentVariable("CLAUDE_USAGE_SELFTEST") == null)
        {
            Form f = new Form { Text = "Claude Token Usage Monitor", FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.CenterScreen, ClientSize = new Size(420, 110), BackColor = Color.FromArgb(22, 26, 35), Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location) };
            f.Controls.Add(new Label { Text = "Setting up Claude Token Usage Monitor", ForeColor = Color.White, Font = new Font("Segoe UI", 12, FontStyle.Bold), AutoSize = true, Location = new Point(24, 22) });
            Panel back = new Panel { BackColor = Color.FromArgb(37, 43, 57), Bounds = new Rectangle(27, 66, 326, 6) }, bar = new Panel { BackColor = Color.FromArgb(108, 140, 255), Bounds = new Rectangle(0, 0, 0, 6) };
            back.Controls.Add(bar); f.Controls.Add(back);
            System.Windows.Forms.Timer t = new System.Windows.Forms.Timer { Interval = 60 };
            t.Tick += delegate { bar.Width = 326 * done / Math.Max(1, all); if (!work.IsAlive) f.Close(); };
            t.Start();
            Application.Run(f);
        }
        work.Join();
        if (wrong != null) throw wrong;
    }
}
