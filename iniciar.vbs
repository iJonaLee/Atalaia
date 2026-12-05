Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptPath = fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "scripts\windows\iniciar.vbs")
command = "wscript.exe """ & scriptPath & """"
If WScript.Arguments.Count > 0 Then command = command & " " & WScript.Arguments(0)
sh.Run command, 0, False
