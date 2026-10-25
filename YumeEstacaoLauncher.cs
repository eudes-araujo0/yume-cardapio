using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class YumeEstacaoLauncher
{
    [STAThread]
    private static void Main()
    {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        string station = Path.Combine(folder, "station.ps1");
        if (!File.Exists(station))
        {
            MessageBox.Show("O arquivo station.ps1 não foi encontrado. Extraia todo o ZIP antes de abrir o aplicativo.", "Yume Estação", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        try
        {
            var start = new ProcessStartInfo("powershell.exe", "-NoProfile -STA -NonInteractive -ExecutionPolicy Bypass -File \"" + station + "\"");
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.WindowStyle = ProcessWindowStyle.Hidden;
            start.WorkingDirectory = folder;
            start.EnvironmentVariables["YUME_CLOUD_URL"] = "https://yume-cardapio.vercel.app";
            Process.Start(start);
        }
        catch (Exception error)
        {
            MessageBox.Show("Não foi possível abrir a estação: " + error.Message, "Yume Estação", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
