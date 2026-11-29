using System;
using System.Diagnostics;
using System.IO;

internal static class GalleryTagScanner
{
    private static int Main(string[] args)
    {
        string project = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(project, "scripts", "gallery-scan-server.mjs");
        if (!File.Exists(script) || !Directory.Exists(Path.Combine(project, "node_modules", "vite")))
        {
            Console.Error.WriteLine("Keep GalleryTagScanner.exe in the project root and run npm ci before first use.");
            if (!Console.IsInputRedirected) Console.ReadLine();
            return 1;
        }
        string options = Array.IndexOf(args, "--codex") >= 0 ? " --codex" : "";
        if (Array.IndexOf(args, "--no-open") >= 0) options += " --no-open";
        try
        {
            using (Process scanner = Process.Start(new ProcessStartInfo
            {
                FileName = "node.exe",
                Arguments = "\"" + script + "\"" + options,
                WorkingDirectory = project,
                UseShellExecute = false
            }))
            {
                scanner.WaitForExit();
                if (scanner.ExitCode != 0 && !Console.IsInputRedirected) Console.ReadLine();
                return scanner.ExitCode;
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("Scanner could not start. Check that Node.js is on PATH. " + error.Message);
            if (!Console.IsInputRedirected) Console.ReadLine();
            return 1;
        }
    }
}
