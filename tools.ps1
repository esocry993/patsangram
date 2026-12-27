$env:RUSTUP_HOME="$PSScriptRoot\.tools\rustup"
$env:CARGO_HOME="$PSScriptRoot\.tools\cargo"
$env:Path="$PSScriptRoot\.tools\git\cmd;$PSScriptRoot\.tools\node;$PSScriptRoot\.tools\mingw64\bin;$env:CARGO_HOME\bin;$env:Path"
