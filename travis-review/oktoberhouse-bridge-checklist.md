# Oktoberhouse → Travis bridge checklist

Source: github.com/bigkatzo/oktoberhouse @ 8e72d23 (Madrid wedding demo seed in Travis)

| Feature | In Travis? | Where |
|---|---|---|
| Splash | Yes | `/plan/index.html` #splash (Travis gradient) |
| Netflix profile picker | Yes | `#pickerOverlay` / `#profileGrid` |
| Traveler roster (add/edit, device-local) | Yes | plan app.js roster + settings |
| Settings sheet | Yes | openSettings in plan |
| Home / trip summary | Yes | `#view-home` |
| Date strip | Yes | `#dateStrip` |
| Flights + airline logos + Nonstop | Yes | `#view-flights` |
| Flight filters / sort / search links | Yes | stop pills, sort, Google Flights |
| Stays cards + detail sheets | Yes | `#view-stays`, `#sheetBackdrop` |
| Stay deck / area filters | Yes | `#stayDeck`, hood pills |
| Stays map (Leaflet) | Yes | `#staysMap` |
| Plan calendar | Yes | `#plan-calendar` |
| Plan activities + propose | Yes | `#plan-activities` |
| Plan picks | Yes | `#plan-picks` |
| Votes / results rankings | Yes | `#view-results` |
| Notes + @mentions | Yes | sheet notes in plan |
| Voter avatars | Yes | vote rows |
| Traveler choices view (Yes/Maybe/No tabs) | Yes | `#choicesBackdrop` |
| Currency ₪/€/$ + pp prices | Yes | `.curr-switch` |
| Notification bell + activity feed | Yes | `#notiPanel` |
| Round 2 / lock schedule | Yes | `#round2Box`, `#finalSchedule` |
| Vote rollback on save failure | Yes | castVote in plan app.js |
| Presence booked/canceled | Yes | home summary |
| Packages | **No** (excluded by request) | PACKAGES=[] ; render stubs |
| Tab (expenses) | Yes (Travis addition) | `/app/trips/[id]` Tab |
| Assistant | Yes (Travis addition) | trip assistant |
| Landing marketing | Yes | `/` LandingPage |
| Voyager eyes | Yes | Voyager.tsx + brand SVGs |
