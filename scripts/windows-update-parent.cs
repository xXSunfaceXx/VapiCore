using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

public static class TestParent {
  public static int Main(string[] args) {
    Console.InputEncoding = new UTF8Encoding(false, true);
    Console.OutputEncoding = new UTF8Encoding(false, true);
    JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };
    if (args.Length == 1 && args[0] == "--hold") { Console.ReadLine(); return 0; }
    if (args.Length > 1 && args[0] == "--after") {
      File.WriteAllText(args[1] + ".tmp", json.Serialize(args));
      File.Move(args[1] + ".tmp", args[1]);
      return 0;
    }
    if (args.Length > 0 && args[0] == "--updated") {
      File.WriteAllText(Path.Combine(Environment.CurrentDirectory, "nsis-test-invocation.json"), json.Serialize(args));
      return 0;
    }
    Dictionary<string, object> plan = json.Deserialize<Dictionary<string, object>>(Console.ReadLine());
    plan["parentPid"] = Process.GetCurrentProcess().Id;
    bool guard = (string)plan["operation"] == "guard";
    string helper = guard ? Path.Combine((string)plan["program"], "resources", "vapicore-update-helper.exe") : Path.Combine((string)plan["workspace"], "helper.exe");
    ProcessStartInfo start = new ProcessStartInfo(helper) { UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true, CreateNoWindow = true };
    using (Process child = Process.Start(start)) {
      child.StandardInput.WriteLine(json.Serialize(plan)); child.StandardInput.Flush();
      string reply = child.StandardOutput.ReadLine();
      Console.WriteLine(reply); Console.Out.Flush();
      if (reply == null || !reply.Contains("ready")) { child.WaitForExit(); return 1; }
      string command = Console.ReadLine();
      if (command == "commit" && !guard) {
        child.StandardInput.WriteLine("commit:" + plan["token"]); child.StandardInput.Flush();
        Console.WriteLine(child.StandardOutput.ReadLine()); Console.Out.Flush();
        return Console.ReadLine() == "exit" ? 0 : 1;
      }
      if (guard && command == "release") { child.StandardInput.WriteLine("release:" + plan["token"]); child.StandardInput.Flush(); }
      child.StandardInput.Close();
      if (!child.WaitForExit(10000)) return 2;
      return guard ? child.ExitCode : 0;
    }
  }
}
