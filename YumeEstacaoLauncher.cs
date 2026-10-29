using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;

internal static class YumeEstacaoLauncher
{
    private static readonly object LogLock = new object();

    private static void Log(string path, string message)
    {
        try
        {
            lock (LogLock)
                File.AppendAllText(path, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine);
        }
        catch { /* A falha de log não pode encerrar a estação. */ }
    }

    [STAThread]
    private static void Main(string[] args)
    {
        bool firstInstance;
        using (var mutex = new Mutex(true, @"Local\YumeEstacaoOnline", out firstInstance))
        {
            if (!firstInstance)
            {
                MessageBox.Show("A Yume Estação já está ativa. Procure o ícone perto do relógio do Windows.", "Yume Estação", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            string folder = AppDomain.CurrentDomain.BaseDirectory;
            string station = Path.Combine(folder, "station.ps1");
            if (!File.Exists(station))
            {
                MessageBox.Show("Os arquivos da Yume Estação não foram encontrados. Instale novamente o aplicativo.", "Yume Estação", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            string logFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "YumeEstacao");
            string logPath = Path.Combine(logFolder, "estacao.log");
            try { Directory.CreateDirectory(logFolder); }
            catch { logPath = Path.Combine(folder, "estacao.log"); }

            for (int attempt = 1; attempt <= 3; attempt++)
            {
                try
                {
                    var start = new ProcessStartInfo("powershell.exe", "-NoProfile -STA -ExecutionPolicy Bypass -File \"" + station + "\"");
                    start.UseShellExecute = false;
                    start.CreateNoWindow = true;
                    start.WindowStyle = ProcessWindowStyle.Hidden;
                    start.RedirectStandardError = true;
                    start.RedirectStandardOutput = true;
                    start.WorkingDirectory = folder;
                    start.EnvironmentVariables["YUME_CLOUD_URL"] = "https://www.yumeculinariaoriental.com.br";
                    if (Array.Exists(args, arg => string.Equals(arg, "/autostart", StringComparison.OrdinalIgnoreCase)))
                        start.EnvironmentVariables["YUME_AUTOSTART"] = "1";

                    using (var process = new Process())
                    {
                        process.StartInfo = start;
                        process.ErrorDataReceived += (sender, data) => { if (data.Data != null) Log(logPath, "ERRO " + data.Data); };
                        process.OutputDataReceived += (sender, data) => { if (data.Data != null) Log(logPath, data.Data); };
                        process.Start();
                        process.BeginErrorReadLine();
                        process.BeginOutputReadLine();
                        process.WaitForExit();
                        if (process.ExitCode == 10) return; // Encerramento pelo menu da bandeja.
                        Log(logPath, "Estação encerrada inesperadamente com código " + process.ExitCode + ". Tentativa " + attempt + "/3.");
                    }
                }
                catch (Exception error)
                {
                    Log(logPath, "Falha ao iniciar: " + error.Message);
                }

                if (attempt < 3) Thread.Sleep(2000);
            }

            MessageBox.Show("A estação não conseguiu permanecer aberta. Consulte o arquivo de diagnóstico em:\n" + logPath + "\n\nA fila de comandas continuará pendente no site.", "Yume Estação", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
