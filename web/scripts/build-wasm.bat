@echo off
setlocal
if not exist "%LOCALAPPDATA%\emsdk\emsdk_env.bat" (
  echo Install the Emscripten SDK at %%LOCALAPPDATA%%\emsdk first.
  exit /b 1
)
call "%LOCALAPPDATA%\emsdk\emsdk_env.bat"
cd /d "%~dp0\..\.."
if not exist "web\lib\wasm" mkdir "web\lib\wasm"
em++ -O3 -std=c++17 mnw.cpp -o web/lib/wasm/mnw.mjs -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createMnw -sSINGLE_FILE=1 -sENVIRONMENT=worker -sINVOKE_RUN=0 -sEXIT_RUNTIME=1 -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=callMain
if errorlevel 1 exit /b 1
em++ -O3 -std=c++17 nsw_approx.cpp -o web/lib/wasm/nsw_approx.mjs -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createNswApprox -sSINGLE_FILE=1 -sENVIRONMENT=worker -sINVOKE_RUN=0 -sEXIT_RUNTIME=1 -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=callMain
exit /b %ERRORLEVEL%
