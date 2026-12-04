@echo off
title Green Hospital - Run Project
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-project.ps1" %*
