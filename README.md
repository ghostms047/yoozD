# 🐆 yoozD — یوز دانلود

> Fast by nature. Smart by design.

yoozD is a modern desktop Download Manager + Full Web Browser + Extension Platform, inspired by IDM but designed to go beyond a traditional download manager.

## 🎯 UX FIRST

**UX is the #1 priority.** The user should not have to learn yoozD; yoozD should be obvious.

### File discovery must be effortless

Do NOT repeat the frustrating file-discovery experience of older download managers. When a webpage contains downloadable content, yoozD should intelligently recognize it and make the correct action obvious: **Download with yoozD**, Download video, Download file, Download image, Download PDF, etc.

Users should not have to hunt through menus, manually copy URLs when unnecessary, guess which button starts a download, or wonder where a file went.

A first-time user should be able to browse, find a file, understand it, download it, see progress, and find it again later. If any step is confusing, redesign the UX.

## ⚡ Download Engine

- Up to **64 connections/segments per download**, when supported by the server
- Smart connection optimization
- Pause / Resume / Retry
- Queues and scheduling
- Multiple simultaneous downloads
- Global and per-download speed limits
- Resume after restart and network interruption
- Duplicate detection
- Automatic categorization
- Filename handling
- Integrity verification where applicable
- Real-time speed and ETA

64 is a maximum capability, not a command to blindly use 64 connections. Choose the useful number based on server limits, network conditions, file size, response behavior, and stability.

## 🌐 Full Browser

Tabs, tab restoration, private browsing, history, bookmarks, sessions, address/search bar, navigation, find in page, zoom, context menus, keyboard shortcuts, and integrated downloads.

Browser and download manager must feel like one product.

## 🔎 Multi-Search

Support Google, Bing, DuckDuckGo, Brave Search, Yahoo, Ecosia, Startpage, and custom search engines.

## 🧠 Smart Download Detection

Detect downloadable resources when technically possible and show filename, type, size, source, status, and a clear contextual download action without notification spam.

## 📚 Download Library

Categories: Videos, Music, Images, Documents, Archives, Programs, ISOs, Other.

Provide instant search, filters, sorting, date/type/source/status filtering, and custom collections.

> Finding a file downloaded yesterday should take seconds, not minutes.

## 🧩 YDE — YoozD Extension

YoozD uses the custom **`.yde`** extension format.

Example: `youtube-tools.yde`, `translator.yde`, `dark-mode.yde`.

A YDE package may contain `manifest.json`, `extension.js`, `styles.css`, `icon.png`, and `README.md`.

Extensions must use explicit permissions such as tabs, pages, downloads, history, bookmarks, storage, notifications, network, and filesystem. Never grant unlimited access by default.

Design a clean versioned YDE API for downloads, tabs, bookmarks, storage, and notifications.

## 🐆 Visual Identity

Name: **yoozD** — **یوز دانلود**

Logo: an Iranian cheetah (Yooz) running with a modern neon identity. Simple, recognizable, professional, fast-looking, and suitable for an app icon. Avoid generic AI-looking branding. Neon should be an accent, not an overwhelming gaming UI.

## 🏗️ Architecture

Keep Browser, Download Engine, Download Database, Download Detection, UI, Extension Runtime, YDE API, Permissions/Security, Settings, Storage, and Notifications modular.

The download engine must be independently testable and should not be tightly coupled to browser rendering.

## 🛡️ Privacy & Security

Provide controls for history, cookies, cache, browser permissions, clipboard monitoring, download telemetry, extension permissions, and browser-data deletion. Do not silently collect unnecessary data.

## 🧪 UX Testing

Before marking a feature complete, test it as a first-time user.

- Can the user immediately understand what can be downloaded?
- Can they start a download without documentation?
- Can they find a previous download within seconds?
- Is the download location obvious?

If not: **redesign it.**

## 🤖 Project CC — Claude Continuity

This repository is part of **Project CC**.

Maintain a root-level `CC_STATUS.txt`. Every Claude/AI account must:

1. Read `CC_STATUS.txt` first.
2. Update it when starting work.
3. Record task, branch, relevant files, discoveries, and known issues.
4. Continue from the recorded state.
5. Update it when finishing.
6. Record completed work, tests, failures, remaining work, and the exact next step.
7. Commit meaningful progress.

Never assume the next Claude account knows the previous context. Keep the handoff concise and actionable.

## 🗺️ Roadmap

- [ ] Foundation and application shell
- [ ] UI system and persistence
- [ ] Download engine and 64-segment support
- [ ] Browser and multi-search
- [ ] Smart download detection
- [ ] Download Library
- [ ] YDE runtime and permission system
- [ ] YDE API and extension manager
- [ ] Accessibility and performance
- [ ] Security audit and UX testing
- [ ] Packaging and release pipeline

## 🧭 Product Philosophy

> **The user shouldn't have to learn yoozD. YoozD should learn how to be obvious.**

Speed matters. Features matter. Power matters. **But clarity and UX matter more.**