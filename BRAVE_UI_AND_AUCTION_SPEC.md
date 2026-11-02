# Brave Design System & Interactive Auction Intelligence Specification

## 1. Executive Summary
This document specifies the complete visual, architectural, and data overhaul of the **IPL Analytics Platform**.
The overhaul addresses three core user mandates:
1. **Brave-Inspired Design System**: Eradicate legacy styling and implement Brave Software's Leo Design System (exact typography, primitive color tokens, border radiuses, dark/light/solar modes, card elevation, and responsive grids).
2. **Real Player Identity Pipeline**: Replace all abbreviated names (e.g., `V Kohli`, `JJ Bumrah`, `RG Sharma`) with verified real full names scraped directly from **Wikidata**, **ESPNCricinfo**, and **Wikipedia**.
3. **Interactive Franchise War Room (Auction & Trade Intelligence)**: Rebuild the Auction Intelligence engine from a static report into an active, interactive franchise decision workspace (live bidding simulator, dynamic budget tracker, Playing XI builder with IPL constraints, deficit solver, and trade simulator).

---

## 2. Brave Leo Design System Specifications

### 2.1 Typography
- **Primary Body Font**: `Inter`, `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
  - Weights: `300` (Light), `400` (Regular), `500` (Medium), `600` (Semi-bold), `700` (Bold)
- **Headings & Display**: `Poppins`, `Inter`, `system-ui, sans-serif`
  - Weights: `600`, `700`, `800`, `900`
  - Letter spacing: `-0.02em` on `h1`/`h2`, `-0.01em` on `h3`/`h4`
- **Monospace / Metric Accents**: `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
  - Used for financial numbers, strike rates, economy figures, and auction purses.

### 2.2 Color Tokens (Brave Leo Primitives)
- **Brave Signature Orange**:
  - Primary: `#FB542B` (`--leo-color-primitive-orange-40`)
  - Accent / Hover: `#F45202` / `#FF7043`
  - Dark / Active: `#E0350B` / `#8F2C00`
  - Glow Shadow: `rgba(251, 84, 43, 0.25)`
- **Brave Blurple / Indigo**:
  - Primary: `#434FCF` (`--leo-color-primitive-blurple-40`)
  - Accent: `#5B67E8` (`--leo-color-primitive-blurple-50`)
  - Deep: `#15192D` (`--leo-color-primitive-blurple-10`)
- **Theme Modes**:
  1. **Dark (Brave Deep Void)**:
     - Background: `#080B11` / `#0B1522`
     - Card Surface: `#111625` / `#151A2E`
     - Card Elevated: `#1A213B`
     - Border: `rgba(255, 255, 255, 0.08)` / `#1E2640`
     - Text Primary: `#F3F4F6`, Text Secondary: `#94A3B8`, Text Muted: `#64748B`
  2. **Light (Brave Crisp Ice)**:
     - Background: `#F8FAFD`
     - Card Surface: `#FFFFFF`
     - Card Elevated: `#F1F5F9`
     - Border: `#E2E8F0` / `rgba(0, 0, 0, 0.08)`
     - Text Primary: `#0F172A`, Text Secondary: `#475569`, Text Muted: `#94A3B8`
  3. **Solar (Brave Amber Glow)**:
     - Background: `#0C0E14` with warm amber tint
     - Card Surface: `#161922`
     - Accent: `#F59E0B` / `#FB542B`
     - Border: `rgba(245, 158, 11, 0.15)`

### 2.3 Distancing, Grids & Card Anatomy
- **Border Radius**:
  - Cards: `1rem` (16px) or `1.25rem` (20px)
  - Interactive Pills & Buttons: `9999px` (`rounded-full`)
  - Badges: `0.5rem` (8px)
- **Card Padding**:
  - Metric / Stat Cards: `1.25rem` to `1.5rem` (20px - 24px)
  - Hero Panels: `2rem` (32px)
- **Container**: Max width `1440px` with responsive padding `1rem` (mobile) to `2rem` (desktop).
- **Navigation Bar**:
  - Brave-style sticky glassmorphic bar (`backdrop-blur-xl bg-opacity-80`).
  - Sleek pill links with active orange accent indicator.
  - Hamburger drawer for responsive mobile/tablet navigation.

---

## 3. Real Player Identity Pipeline

### 3.1 Data Source Hierarchy
1. **Cricsheet People Registry** (`data/people.csv`):
   - Maps all 809 unique player hex identifiers (e.g., `ba607b88`, `462411b3`) directly to official `key_cricinfo` IDs.
2. **Wikidata SPARQL & REST Resolution**:
   - Matches `wdt:P2697` (ESPNCricinfo Player ID) to retrieve full official names (e.g. `Virat Kohli`, `Rohit Sharma`, `Jasprit Bumrah`, `Ajit Agarkar`).
3. **Curated High-Profile Override & Verification**:
   - Ensures legends with initials (e.g. `MS Dhoni` -> `Mahendra Singh Dhoni`, `AB de Villiers` -> `Abraham Benjamin de Villiers`) have official full titles.

### 3.2 Database Schema & Backend Updates
- `database/ipl_analysis.db` `players` table updated with column `full_name VARCHAR(120)`.
- All backend endpoints (`/api/players`, `/api/players/{id}`, `/api/auction/...`, `/api/batting/...`, `/api/bowling/...`) return both `full_name` and `display_name`, prioritizing `full_name` in search, cards, and profiles.

---

## 4. Interactive Auction Intelligence Architecture

### 4.1 Usable Interactive Tools
Instead of static JSON cards, the Auction Intelligence page provides 4 interactive modules:
1. **Live Purse & Squad Simulator**:
   - Dynamic purse remaining tracker with interactive bid simulator.
   - Live slots tracker: Total Squad (18-25 max), Overseas Cap (max 8 allowed, max 4 in Playing XI).
2. **Interactive Deficit Solver**:
   - Highlights franchise weaknesses (e.g., death bowling economy > 10.5, middle-overs strike rate < 125).
   - Recommends actionable target players with matching skill tags and projected value-for-money score.
3. **Playing XI Dynamic Builder**:
   - Drag/click squad selector to build matchday XI.
   - Enforces IPL match rules: Minimum 1 Wicketkeeper, Maximum 4 Overseas players, Minimum 5 bowling options.
   - Calculates composite Team Power Index.
4. **Franchise Trade Window Simulator**:
   - Interactive swap simulator: select player out, player in.
   - Displays real-time delta on squad balance, purse balance, and net efficiency.

---

## 5. Implementation Roadmap
1. Complete Wikidata / Cricinfo full-name scraping script and update `database/ipl_analysis.db`.
2. Update backend services (`backend/main.py` and `backend/auction.py`) to expose `full_name`.
3. Overhaul frontend styles (`frontend/src/index.css`) with Brave Leo design tokens.
4. Redesign all frontend components and pages to match Brave layout and cards.
5. Build interactive Auction Intelligence workspace in `frontend/src/pages/AuctionPage.tsx`.
6. Run full test suite, build frontend, commit to git, deploy backend to Render and frontend to Firebase Hosting.
