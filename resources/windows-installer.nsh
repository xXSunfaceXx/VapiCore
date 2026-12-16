!macro customHeader
  !ifndef BUILD_UNINSTALLER
    !ifdef APP_32
      !error "Unsupported VapiCore payload"
    !endif
    !ifdef APP_64
      !ifdef APP_ARM64
        !error "Build separate VapiCore installers per architecture"
      !endif
      VIAddVersionKey /LANG=1033 "VapiCorePayload" "vapicore-nsis-v1:x64"
    !else
      !ifndef APP_ARM64
        !error "Missing VapiCore payload"
      !endif
      VIAddVersionKey /LANG=1033 "VapiCorePayload" "vapicore-nsis-v1:arm64"
    !endif
  !endif
!macroend

!macro customCheckAppRunning
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${If} $R0 != 603
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro customInstall
  ClearErrors
  FileOpen $R0 "$INSTDIR\resources\vapicore-installation.json" w
  ${If} ${Errors}
    SetErrorLevel 2
    Quit
  ${EndIf}
  ${If} $installMode == "all"
    FileWrite $R0 '{"schemaVersion":1,"protocol":"vapicore-nsis-v1","scope":"machine"}'
  ${Else}
    FileWrite $R0 '{"schemaVersion":1,"protocol":"vapicore-nsis-v1","scope":"user"}'
  ${EndIf}
  FileClose $R0
  ${If} ${Errors}
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend
