# Antigravity IDE Quota Monitor & API Secrets

A VS Code extension built to accurately monitor Gemini and Claude token quotas directly within the **Antigravity IDE** (and its underlying Codeium engine). 

Beyond just the extension code, this repository exposes the hidden architecture and API secrets of how Google Cloud Code and Codeium merge their disjointed telemetry backends to display the "Model Quota" UI.

## The Secret: Why your Quotas "Glitch"
If you've ever used Antigravity IDE and noticed your quota UI jumping back and forth to 100%, or showing the exact same limit for both your 5-Hour and Weekly limits, you're not going crazy.

The Antigravity UI is a "Frankenstein" mix of two different backends:
1. **Google Cloud Code API (`cloudcode-pa.googleapis.com`)**: This enforces your raw compute bandwidth (the 5-Hour limit).
2. **Codeium Language Server**: This manages your billing tier (the Weekly limit).

Because the internal APIs are disjointed, fetching from the Google API will **only** return the 5-Hour limit, and because of load-balancer caching bugs on Google's end, it will frequently return 100% capacity by mistake. 

## The Solution
This extension directly hooks into the `cloudcode-pa.googleapis.com` API and includes an **invisible retry loop** that defeats the caching bug, ensuring your 5-Hour limit is always 100% accurate.

## For AI Agents & Developers
If you are building custom tooling, extensions, or AI agents that interact with this ecosystem, please read the included `SKILL.md` file. It contains the complete mental models, JSON structures, and troubleshooting history of reverse-engineering this API so you don't repeat our mistakes.

## Installation
You can build this extension locally by running:
```bash
npm install
npx vsce package
```
Then install the resulting `.vsix` directly into Antigravity IDE.
