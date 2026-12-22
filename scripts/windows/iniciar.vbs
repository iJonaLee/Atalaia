' Inicia o Atalaia em segundo plano (sem janela). Duplo clique para usar.
' Com qualquer argumento, nao abre a pagina de pareamento (inicio automatico).
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
baseDir = fso.GetParentFolderName(fso.GetParentFolderName(scriptDir))
sh.CurrentDirectory = baseDir

nodePath = fso.BuildPath(baseDir, "runtime\node.exe")
If Not fso.FileExists(nodePath) Then
  If sh.Run("cmd /c where node", 0, True) <> 0 Then
    MsgBox "Node.js nao encontrado. Instale em nodejs.org e tente de novo.", 48, "Atalaia"
    WScript.Quit 1
  End If
  nodePath = "node"
End If

dataDir = fso.BuildPath(baseDir, "data")
If Not fso.FolderExists(dataDir) Then fso.CreateFolder(dataDir)
For Each fileName In Array(".token", ".pid", ".atalaia-rune-page.json", "porta.txt", "atalaia-config.json", "atalaia.log", "ip.txt")
  oldPath = fso.BuildPath(baseDir, fileName)
  newPath = fso.BuildPath(dataDir, fileName)
  ' Move sem travar o launcher se o arquivo estiver em uso por outro processo.
  On Error Resume Next
  If fso.FileExists(oldPath) And Not fso.FileExists(newPath) Then fso.MoveFile oldPath, newPath
  On Error Goto 0
Next
agentPath = fso.BuildPath(baseDir, "src\agent.js")
logPath = fso.BuildPath(dataDir, "atalaia.log")
command = """" & nodePath & """ """ & agentPath & """"
If WScript.Arguments.Count = 0 Then command = command & " --abrir"
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "demo" Then command = command & " --demo"
End If
command = command & " > """ & logPath & """ 2>&1"
sh.Run "cmd /c """ & command & """", 0, False
