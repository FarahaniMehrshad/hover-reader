@echo off
title Hover Reader
cd /d "%~dp0"
node start.js
if errorlevel 1 pause
