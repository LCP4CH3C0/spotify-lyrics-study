@echo off
rem Lyrics Study (prototype) - puts the working copy into Spotify.
rem
rem Copies extension\lyricsStudy.js to Spicetify, enables it and runs "spicetify apply".
rem Spotify restarts. Run it again after every change to the file.
rem To take it out again, run it with the argument: remove
setlocal

net session >nul 2>&1
if not errorlevel 1 (
  echo Do not run this as administrator: Spicetify refuses to, and it would break later runs.
  goto end
)

set "SPICETIFY=spicetify"
where spicetify >nul 2>&1 || set "SPICETIFY=%LOCALAPPDATA%\spicetify\spicetify.exe"
set "FOLDER=%APPDATA%\spicetify\Extensions"
set "MODE=%~1"

call :one lyricsStudy.js
rem After a Spotify update, "apply" stops with "Spotify version and backup version
rem are mismatched" and asks for "spicetify backup apply": that is done here.
set "LOG=%TEMP%\dev-prototypes-apply.log"
"%SPICETIFY%" apply >"%LOG%" 2>&1
type "%LOG%"
findstr /c:"backup apply" "%LOG%" >nul
if not errorlevel 1 (
  echo.
  echo Spotify was updated: making a new backup of it and applying again...
  "%SPICETIFY%" backup apply
)
del "%LOG%" 2>nul
goto end

:one
if /i "%MODE%"=="remove" (
  "%SPICETIFY%" config extensions %1-
  del "%FOLDER%\%1" 2>nul
  goto :eof
)
copy /y "%~dp0..\extension\%1" "%FOLDER%\%1" >nul
if errorlevel 1 (
  echo Could not copy %1. Is Spicetify installed?
  goto :eof
)
rem "config extensions <name>" appends to the list; skip it when already enabled.
"%SPICETIFY%" config extensions | findstr /c:"%1" >nul
if errorlevel 1 "%SPICETIFY%" config extensions %1
goto :eof

:end
echo.
pause
