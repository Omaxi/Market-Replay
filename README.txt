CHART LAB - CSV chart, market replay, paper trading & analytics
===============================================================

FILES
  index.html      the chart app (open this one)
  analytics.html  performance report (opens from the "Analytics" button)
  Keep both files in the same folder.

HOW TO RUN
1. Unzip the folder.
2. Double-click index.html (Chrome / Edge / Firefox / Safari). No install,
   no server, no internet needed.
3. Click "+ New Backtest", import a CSV and wait for integrity validation. Configure the date range, initial capital, daily drawdown and maximum drawdown, then start the backtest.
   A 300,000-row 1-minute file loads in about 1-3 seconds.

CSV FORMAT
  Header: date, time, open, high, low, close, volume
  - date and time in separate columns (any order of columns, , ; or TAB).
  - Dates: 20260102, 2026-01-02, 2026.01.02, 02/01/2026, 01/02/2026 (DD/MM or
    MM/DD is detected from the file), 15-Mar-2026, ISO 2026-01-02T10:30:00,
    epoch seconds/ms.   Times: 2:00:00, 02:00, 0200, 10:30 PM.
  - Times are shown exactly as written in the file (no timezone shift).

NEW BACKTEST / REPLAY (trade the market as if it were live)
  1. Use "+ New Backtest" to import and validate the CSV, choose a date range and configure account risk limits. The app stops the replay if daily or maximum equity drawdown is breached; save the Analytics report or restart the session from the stop dialog.
  2. After starting, click the chart bar where you want the replay to begin.
     Everything after that bar is hidden.
  3. Use the bar at the bottom of the chart:
       ▶/❚❚ play / pause (Space)   ⏭ next bar (Right arrow)
       speed 1x ... 300x (bars per second)   Select bar = new start   Exit
     You can switch timeframe (1m, 5m, 15m, 1h, 4h, D) while replaying;
     the last candle forms tick by tick from the 1-minute data.
  4. Use the panel on the right to trade:
       Market / Limit / Stop, lots, entry price (pending orders), SL, TP.
       BUY / SELL buttons place the order.
     Open positions and pending orders are drawn on the chart:
       - drag the SL / TP / pending-entry lines with the mouse
       - click the ✕ on a line label to close a position or cancel an order
       - "Close all" closes everything at the current price
     SL is checked before TP when both are touched inside one candle.
     Exit replay closes open positions at the current price.
  Account: set the starting balance and the contract size (XAUUSD = 100 means
  1 lot = 100 oz; use 100000 for forex pairs, 1 for crypto/stocks in units).
  P&L = price difference x lots x contract size. "Reset account & history"
  applies the new balance and clears trades. Trades are saved in the browser.

ANALYTICS
  Click "Analytics" (top bar): a new page opens with equity curve, drawdown,
  KPIs (net profit, win rate, profit factor, expectancy, max drawdown, streaks,
  holding time...), P&L by direction BUY/SELL, session, day of week, hour,
  month, exit reason, per-trade P&L, full trades log and CSV export.
  Sessions use the entry time in your data: Asia 00-08, London 08-13,
  New York 13-21, Late 21-24.

CHART TOOLS (left toolbar, top to bottom)
  crosshair, trend line, horizontal line, rectangle, fib retracement,
  long position, short position, measure, text | magnet, keep drawing, lock,
  hide, remove all | undo, redo.
  Click a drawing to select / move / resize it. Delete removes it, Esc cancels.
  Ctrl+Z / Ctrl+Y = undo / redo. Wheel = zoom, drag = scroll.
  Top bar: Candles menu (candles, hollow, bars, line, area), Indicators
  (Supertrend, MACD, EMA 20, RSI, Volume), Go to (date), Alerts (price line),
  camera (PNG), sliders (grid), sun (light/dark theme).

OFFLINE AUDIO FIX
The soundtrack and take-profit hit MP3 files are embedded in audio-data.js as data URLs. This allows playback from the extracted portable folder opened directly with file://, without fetching local MP3 files or running a server.
