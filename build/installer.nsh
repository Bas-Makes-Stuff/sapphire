; "Restart to update": open Sapphire as soon as the new files are in place.
!macro customInstall
  ${if} ${isForceRun}
  ${andIf} ${Silent}
    Exec '"$appExe" --updated'
  ${endIf}
!macroend
