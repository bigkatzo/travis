# Oktoberhouse → Travis Feature Bridge Checklist

Source: `/agent/repos/oktoberhouse` @ **`8e72d23`**  
(“Harden choices prices and revert optimistic votes on save failure”)

Data volume at this commit: **5 profiles**, **102 flights**, **55 stays**, **42 packages**, **42 recommendations**, **8 couple routes**, **7 activity slots**.

Legend:
- **Packages?** `YES — SKIP` = Packages feature (do not port as a product surface)
- **OH-specific** = Oktoberhouse / Madrid / wedding copy or data that must be replaced for Travis

---

## A. Top-level views & navigation

### Nav items (primary chrome)

| Nav key | Label (UI) | View DOM | Notes |
|---------|------------|----------|-------|
| `flights` | Oktober Airlines | `#view-flights` | Default tab; desktop + bottom nav |
| `stays` | Stays | `#view-stays` | List + map modes |
| `plan` | Plan | `#view-plan` | Sub-tabs: calendar / activities / picks |
| `results` | Votes | `#view-results` | Rankings, round 2, schedule |
| `home` | (brand tap) | `#view-home` | Trip summary; **not** in bottom/desktop nav |

**Primary functions:** `setNav`, `currentList`, `enterList`, `renderAll`, `saveUiState` / `applySavedUiState`  
**DOM / attrs:** `[data-nav]`, `.dnav-btn`, `.bnav-btn`, `#brandHome`, `[data-home-go]`  
**Packages?** No (but dead `packages` nav still handled in JS — see Packages)  
**OH-specific:** “Oktober Airlines”, brand “Oktoberhouse · Madrid Edition”

**URL query params:**
- `?profile=<id>` — preselect traveler; skips splash if set
- `?tab=<nav>` — initial view (`flights|stays|plan|results|home`)
- `?plan=<tab>` — plan sub-tab (`calendar|activities|picks`); `plan=map` forces stays map mode

**Views array:** `VIEWS = ["home", "flights", "stays", "plan", "results"]`  
**Nav buttons array:** `NAVS = ["flights", "stays", "plan", "results"]`

---

## B. Inventory: localStorage keys

| Key | Purpose |
|-----|---------|
| `oktober_ui_state` | Persisted UI filters/nav (`UI_FIELDS`) |
| `oktober_profile` | Selected traveler id |
| `oktober_curr_<profileId>` | Per-profile currency (`ILS`/`EUR`/`USD`) |
| `oktober_curr_default` | Currency when no profile |
| `oktober_roster_local` | Local traveler add/edit (types, added, edits) |
| `oktober_my_contact_<profileId>` | Email / WhatsApp on device only |
| `oktober_votes_cache` | Offline/cache of ballots |
| `oktober_activity_cache` | Activity feed cache |
| `oktober_proposals_cache` | User-proposed activities |
| `oktober_round2_cache` | Final-round flight/stay picks |
| `oktober_contact_saved_cache` | Server “contact saved” flags (legacy shape) |
| `oktober_presence_cache` | Joined / booked / canceled |
| `oktober_notes_cache` | Per-item notes threads |
| `oktober_feed_seen_at` | ISO timestamp for notification badge |

**`oktober_ui_state` fields (`UI_FIELDS`):**  
`nav`, `dates`, `tier`, `pkgSort`, `fltStops`, `fltSort`, `fltVotedOnly`, `stayCat`, `staySort`, `stayVotedOnly`, `actMostVoted`, `actVotedOnly`, `areas`, `planTab`, `recFilter`, `staysView`, `resTab`, `resSort`, `resVotedOnly`, `resNoVeto`, `feedFilter`

---

## C. Inventory: API surface

### `GET/POST /api/votes` (`api/votes.js`)

| Method / action | Body / query | Effect |
|-----------------|--------------|--------|
| **GET** | optional `?profile=` | Full public state: votes, activity, proposals, round2, contactSaved, presence, notes, storeMeta, clientDirect |
| **POST** (default vote) | `{ voter, itemId\|packageId, vote?, comment?, proposedTime? }` | Upsert/clear ballot entry; activity event |
| **POST `action: "contact"`** | `{ voter }` | No-op write; returns public state (contacts not stored server-side in v2) |
| **POST `action: "presence"`** | `{ voter, joined?, status: "booked"\|"canceled"\|null }` | Trip presence |
| **POST `action: "round2"`** | `{ voter, kind: "flight"\|"stay", itemId }` | Propose/accept/clear final pick; lock at majority (≥4 people) |
| **POST `action: "propose"`** | `{ voter, slotId, name, area?, note?, proposedTime?, id? }` | Shared proposal + auto Yes vote on `act-{slot}-{id}` |
| **POST `action: "note"`** | `{ voter, itemId, text, noteId? }` | Append note to shared notes thread |

**Storage backends:** Vercel Blob (if token), else restful-api.dev v2 (per-traveler ballot + shared + activity), with memory/`/tmp` cache and bundled `votes-snapshot.json` fallback. Client may get `clientDirect: true` and read/write ballots via CORS (`directReadAllVotes`, `directSaveVote`).

**Activity `action` values emitted:** vote change (implicit), `propose`, `r2-propose`, `r2-accept`, `r2-lock`, `note`

### `GET /api/prices` (`api/prices.js`)

| Method | Effect |
|--------|--------|
| **GET** | Live Kiwi flights + trivago stays + Frankfurter FX; returns `{ ok, checkedAt, fx, flights, stays, apiFlights, apiStays, errors }` |

**OH-specific:** TLV↔MAD May–Jun 2027 windows, group of 7, Madrid radius, wedding-dated Kiwi snapshot.

---

## D. Feature checklist (exhaustive)

### 1. Splash screen
- **Functions:** `playSplash`
- **DOM:** `#splash`, `.splash-bg`, `.splash-title`, `.splash-kicker`, `.splash-rm`
- **Packages?** No
- **OH-specific:** Video `/splash-group.mp4`, title “Oktoberhouse”, “R&M” (Rafa & Maia)
- **Notes:** Auto-hides if `?profile` or saved profile; tap/Enter/timeout close

### 2. Profile picker (“Netflix”-style)
- **Functions:** `showPicker`, `hidePicker`, `renderPicker`, `selectProfile`, `updateProfileBtn`, `markJoined`
- **DOM:** `#pickerOverlay`, `#profileGrid`, `#pickerSkip`, `#pickerTravelerForm`, `.profile-tile`, `[data-pick]`, `[data-add-traveler]`, `#openPickerBtn`, `#pDot`, `#pName`
- **Packages?** No
- **OH-specific:** Profiles Arik / Batya / Adina / Eitan & Gabi / Noy & Sebas; edition “Madrid Edition · May 2027”; brand Oktoberhouse
- **Notes:** Skip = browse without profile; selecting profile marks `presence.joined`

### 3. Traveler roster (local add/edit)
- **Functions:** `loadRoster`, `saveRoster`, `applyRoster`, `openTravelerForm`, `closeTravelerForm`, `renderTravelerForm`, `saveTravelerDraft`, `setTravelerType`, `cartoonizePhoto`, `boxBlurArr`, `initialsOf`
- **DOM:** `#travelerFormEl`, `#tfPhoto`, `#tfPreview`, `#tfCancel`, `[data-tf-type]`, `#pickerTravelerForm`, `#settingsTravelerForm`, `[data-roster-edit]`, `#setAddTraveler`, `#setEditMe`
- **Packages?** No
- **OH-specific:** Base roster from wedding party; room types solo/shared/couple for split math
- **Notes:** Device-only; cartoon avatar filter on photo upload; colors from `ROSTER_COLORS`

### 4. Settings sheet
- **Functions:** `openSettings`, `renderSettings`, `saveContact`, `loadLocalMyContact`, `saveLocalMyContact`
- **DOM:** `#sheetContent` (reused), `#settingsContactForm`, `#setSwitch`, `#closeSheetBtn`, `.roster-list`, `#settingsTravelerForm`
- **Packages?** No
- **OH-specific:** Contact placeholder examples; groupSize/roomCount derived from wedding roster
- **Notes:** Opened from profile button when logged in; contact email/WhatsApp **device-only** (not shared store)

### 5. Home / trip summary
- **Functions:** `renderHome`, `renderSummaries`, `summaryTravelers`, `summaryRowsHtml`, `myTripControlsHtml`, `travelerStatus`, `travelerHasVote`, `travelerHasProposed`, `setMyTripStatus`, `postPresence`
- **DOM:** `#view-home`, `#homeSub`, `#homeCounts`, `#homeSummary`, `[data-traveler]`, `[data-trip-status]`, `[data-home-go]`, `[data-open-choices]`
- **Packages?** No
- **OH-specific:** “Madrid Edition · May 2027”
- **Statuses:** `none` / `joined` / `voting` / `proposed` / `booked` / `canceled`
- **Notes:** Brand home tap → home; booked/canceled controls; remote travelers appear from votes/presence/proposals

### 6. Currency switcher + FX
- **Functions:** `loadCurrency`, `saveCurrency`, `syncCurrencyUI`, `moveThumb`, `money`, `moneyText`, `fmt`, `rollPrices`, `fetchPrices` (FX part)
- **DOM:** `.curr-switch`, `#currThumb`, `.curr-btn[data-curr]`, `.amt[data-usd]`, `#fxFoot`, `#refreshFoot`
- **Packages?** No
- **OH-specific:** Default FX ILS/EUR for Israeli/Euro trip; shekel glyph font override `.ils`
- **Notes:** Per-profile persistence; Ola animates `.amt` on switch (includes open **choices** cards); Frankfurter via `/api/prices`

### 7. Date window strip
- **Functions:** `renderDateStrip`, `selectedWindow`, `tripRange`, `getSelectedNights`
- **DOM:** `#dateStrip`, `.date-chip`
- **Packages?** Filters packages too (skip that path)
- **OH-specific:** All `DATE_WINDOWS` are May–Jun 2027 Madrid windows (`4n`, `5n-2631`, `5n-2701`, `25-1`, `26-2`, `24-31`, `6d`, `8d`, `all`)

### 8. Flights (“Oktober Airlines”)
- **Functions:** `renderFlights`, `syncFlightFilterButtons`, `airlineLogoCodes`, `airlineLogos`, `openFlightSheet`, `flightFareSection`, `researchedFareSection`, `fareBlockFor`, `fareFactsFromNote`, `fareFamilyFromNote`, `fareAirlineKey`, `flightEngineLinks`, `flightDatesIso`, `applyLivePrices`, `fetchPrices`
- **DOM:** `#view-flights`, `#pricesAsOfText`, `#refreshPricesBtn`, `#stopPills`, `#fltMostVotedBtn`, `#fltVotedOnlyBtn`, `#fltSort`, `#fltCount`, `#flightsList`, sheet content for flight detail
- **Filters:** all / nonstop / 1stop / safe (no wedding clash); most voted; voted only; sort price/nonstop/votes
- **Packages?** No
- **OH-specific:** TLV↔MAD, weddingClash flags, airline logos under `/airlines/`, “Oktober Airlines” branding, Google Flights deep links, Kiwi booking URLs, fare rules table for UX/IB/LY/etc.
- **Latest / related:** Live refresh every 3h + manual Refresh

### 9. Stays list
- **Functions:** `renderStays`, `renderStaysInner`, `renderAreaPills`, `toggleArea`, `areaGroupOf`, `stayPassesFilters`, `getStayCostForNights`, `zoneRank`, `galleryHtml`, `wireGalleries`, `listingUrl`, `listingBtn`, `stayPhotos`, `openStaySheet`, `renderStayModalMap`, `destroyStayModalMap`
- **DOM:** `#view-stays`, `#staysMeta`, `#stayCatPills`, `#stayMostVotedBtn`, `#stayVotedOnlyBtn`, `#staySort`, `#stayCount`, `#stayHoodPills`, `#staysGrid`, `#stayDeck`, `#stayDots`, `#stayPos`, `#staysViewFab`, `#mapAreaNote`, `#clearMapArea`
- **Categories:** all / apartment / hostel / budget / aparthotel / midrange / confirmed
- **Packages?** No
- **OH-specific:** Madrid neighborhoods (`AREA_GROUPS`), wedding hotel badges, “Group rate via wedding contact”, Castillo venue on map, Lin Stars / couple picks badges
- **Notes:** Phone snap deck; photo galleries; sheet with mini-map

### 10. Stays map mode
- **Functions:** `setStaysView`, `renderMap`, `renderMapShell`, `loadLeaflet`, `refreshMapData`, `regroupStays`, `applyMapLayers`, `syncLayerButtons`, `renderMapChips`, `renderMapFoot`, `fitSelectedAreas`, `selectStay`, `showGroupPreview`, `closePreview`, `previewCardHtml`, `renderPreviewCards`, `setupTouchGestures`, `onMapMoved`, `stayInMapBounds`, `bubbleIcon`, `plainIcon`
- **DOM:** `#staysMap`, `#tripMap`, `#mapPreview` (created), `#touchHint`, `[data-layer]`, `[data-hood]`, `.view-fab` `#staysViewFab`
- **Layers:** stays / picks / sights (`state.mapLayers`)
- **Packages?** No
- **OH-specific:** `VENUE` Castillo de Viñuelas marker; Madrid `CITY_CENTER`; `ATTRACTIONS` sightseeing pins; couple/recommendation markers
- **Notes:** Viewport filter (`mapArea`); clustered price bubbles; two-finger pan on touch

### 11. Plan — Calendar
- **Functions:** `renderCalendar`, `setPlanTab`, `renderPlan`, `evRow`, `freeRow`, `slotVisible`
- **DOM:** `#view-plan`, `#planTabs`, `#plan-calendar`, `[data-plan="calendar"]`
- **Packages?** No
- **OH-specific:** `TRIP_DAYS`, `WEDDING_EVENTS` (Toledo, La Previa, Shabbat, Wedding at Castillo), arrival/departure notes May 2027

### 12. Plan — Activities (slots, propose, times)
- **Functions:** `renderActivities`, `getSlotItems`, `actScore`, `renderProposeForm`, `proposeActivity`, `renderTimeChips`, `renderTimePrompt`, `wireTimeControls`, `castVote` (time path), `findActivity`, `openActivitySheet`, `isOfficial`, `smallAvHtml`
- **DOM:** `#plan-activities`, `[data-act-most]`, `[data-act-voted]`, `[data-act-reset]`, `[data-propose]`, `[data-propose-form]`, `[data-propose-cancel]`, `[data-open-time]`, `[data-time-preset]`, `[data-time-save]`, `[data-time-skip]`, `[data-time-input]`, `#slot-{slotId}`
- **Slots (`ACTIVITY_SLOTS`):** `arrival`, `thu-evening`, `fri-day`, `fri-late`, `sat`, `sun-day`, `departure`
- **Packages?** No
- **OH-specific:** Slot labels tied to wedding week; presets `SLOT_TIME_PRESETS`; official couple options; Lin Stars; options from `RECOMMENDATIONS` + `COUPLE_ROUTES`
- **Notes:** Propose adds shared proposal + Yes vote; Yes opens optional time prompt; Most voted / Voted only filters

### 13. Plan — Picks (recommendations)
- **Functions:** `renderPicks`, `recCard`, `routeCard`, `recMatches`, `curatorLinks`, `linStars`, `findPick`, `pickName`
- **DOM:** `#plan-picks`, `[data-recf]`
- **Packages?** No
- **OH-specific:** “Maia & Rafa’s pick” badge (`COUPLE_BADGE`), wedding hotel badge, Lin Stars, Madrid curator list (`RECOMMENDATIONS`, `COUPLE_ROUTES`)

### 14. Voting core (Yes / Maybe / No)
- **Functions:** `castVote`, `postVotes`, `enqueueVoteSave`, `wireVotes`, `voteButtons`, `getTally`, `tallyPill`, `voterAvatars`, `noVoterAvatars`, `sheetVoteBlock`, `refreshSheetVotes`, `confirmVote`, `showToast`
- **DOM:** `[data-vote]`, `[data-sheetvote]`, `.vbtn`, `#toast`
- **Packages?** Vote path accepts `packageId` alias — **SKIP package ids**
- **OH-specific:** Majority / groupSize from wedding roster people counts
- **Latest (8e72d23):** On save failure after optimistic UI → **rollback** prev vote/comment/time, rewrite `oktober_votes_cache`, toast “Vote did not save. Try again.”, re-`fetchVotes`. Retries via `postVotes`; 503/409/5xx → CORS `directSaveVote` fallback before rollback.

### 15. Vote confirmation motion
- **Functions:** `confirmVote` (anime.js stroke + Motion burst + vibrate)
- **DOM:** `.vbtn.active`, `.burst`
- **Packages?** No
- **OH-specific:** None (generic UX)

### 16. Detail sheets (flight / stay / activity / package)
- **Functions:** `showSheet`, `closeSheet`, `enableSheetDrag`, `openFlightSheet`, `openStaySheet`, `openActivitySheet`, `openPackageSheet` (**SKIP**), `openOption`, `wireSheetClose`, `meClass`
- **DOM:** `#sheetBackdrop`, `#sheetContent`, `#closeSheetBtn`, `.sheet-grab`
- **Packages?** `openPackageSheet` / `calcPackageSplits` → **YES — SKIP**
- **OH-specific:** Fare researched tables; wedding hotel; group rate copy; package sheet entirely OH combo product

### 17. Notes threads + @mentions
- **Functions:** `notesForItem`, `notesInner`, `refreshSheetNotes`, `saveNote`, `mentionLabels`, `mentionsIn`, `mentionQueryAt`, `updateMentionMenu`, `noteHtml`, `noteTime`, `commentsBlock`
- **DOM:** `#sheetComment`, `#saveCommentBtn`, `[data-notes-for]`, `[data-notes-list]`, `[data-mention-menu]`, `[data-mention]`, `[data-note-status]`
- **Packages?** No
- **OH-specific:** Mention labels from traveler roster names
- **API:** `action: "note"`; optimistic pending + rollback on fail; Ctrl/Cmd+Enter save

### 18. Results / rankings (“Group Votes”)
- **Functions:** `renderResults`, `getParticipation`, `resolveItem`, `getAllActivityItems`, `pickLeader`, `rankThumb`, `syncSegThumb`, `copyGroupSummary`
- **DOM:** `#view-results`, `#votesSub`, `#shareSummaryBtn`, `#partStrip`, `#resTabPills`, `#segThumb`, `#resFilterPills`, `#resMostVotedBtn`, `#resVotedOnlyBtn`, `#resNoVetoBtn`, `#resSort`, `#resCount`, `#rankList`
- **Tabs:** all / flights / stays  
- **Filters:** most voted, voted only, no vetoes; sort votes/yes/price
- **Packages?** No
- **OH-specific:** Copy summary header “Oktoberhouse · Madrid Edition”; part avatars open choices

### 19. Final picks / round bar (code present; DOM optional)
- **Functions:** `renderFinalPicks`, `renderRoundBar`
- **DOM:** `#finalPicks`, `#roundBar` (queried; **not in current `index.html`** — no-ops if missing)
- **Packages?** No
- **OH-specific:** Level 1–3 shortlist language; wedding-week framing
- **Notes:** Keep for port if Travis wants early-leader cards; currently dormant in HTML

### 20. Round 2 — Propose & lock
- **Functions:** `getRound2Summary`, `castRound2`, `renderRound2Box`, `normalizeRound2Client`
- **DOM:** `#round2Box`, `#r2Toggle`, `[data-r2-accept]`, `[data-r2-propose]`, `[data-r2-select]`, `[data-r2-clear]`
- **Packages?** No
- **OH-specific:** Lock threshold uses `PROFILE_PEOPLE` / majority (≥4 of 7); flight/stay shortlists from Madrid options
- **API:** `action: "round2"`; activity `r2-propose` / `r2-accept` / `r2-lock`

### 21. Locked final schedule
- **Functions:** `renderFinalSchedule`
- **DOM:** `#finalSchedule`, `#schedEditActs`
- **Packages?** No
- **OH-specific:** Hard-coded Thu–Sun wedding week schedule days; `WEDDING_EVENTS` anchors
- **Notes:** Shows when flight and/or stay locked in round 2

### 22. Notifications bell + activity feed
- **Functions:** `openNotiPanel`, `closeNotiPanel`, `updateBellBadge`, `feedSeenAt`, `getActivityFeedEntries`, `renderActivityFeed`, `relTime`, `pushLocalActivity`
- **DOM:** `#notiBellBtn`, `#notiBadge`, `#notiBackdrop`, `#notiPanel`, `#notiCloseBtn`, `#activityFeed`, `[data-feed-f]`, `[data-feed-open]`, `[data-open-choices]`
- **Packages?** No
- **OH-specific:** Feed text can name Madrid items; otherwise generic
- **Notes:** Unread = events after `oktober_feed_seen_at`; filters all/flight/stay/activity; opens choices on avatars

### 23. Traveler choices view ⭐ latest
- **Functions:** `openChoicesView`, `closeChoicesView`, `loadTravelerChoices`, `directReadBallot`, `choicesItemKind`, `choicesThumbHtml`, `choicesCardModel`, `buildChoicesBuckets`, `choicesCount`, `renderChoicesPanel`, `wireChoicesPanel`, `renderChoicesView`
- **DOM:** `#choicesBackdrop`, `#choicesSheet`, `#choicesWho`, `#choicesCloseBtn`, `#choicesBody`, `[data-open-choices]`, `[data-choices-tab]`, `[data-ch-open]`, `[data-ch-img]`, `.ch-price` / `.amt`
- **Packages?** No (packages votes not modeled as first-class in choices cards; unknown ids fall through as activity)
- **OH-specific:** Airline logos / Madrid stay photos; activity wedding ring emoji for official items
- **Latest notes (71ab852 → 8e72d23):**
  1. Profile pictures open choices — **does not** change voting profile / picker
  2. Tabs Yes / Maybe / No with counts; empty tabs allowed (“Nothing in this tab yet.”)
  3. Prefer first non-empty tab on open (`preferTab`)
  4. **Currency:** prices via `fmt()` → `.amt[data-usd]`; currency switch `rollPrices` updates open choices without full re-render; stay prices use `getStayCostForNights` + selected nights; flights show `pp`
  5. Harden: never escape `fmt()` HTML into meta text; load fails soft with error state (no fake empty ballot unless `votesLoadOk`)
  6. Card click closes choices and opens flight/stay/activity sheet

### 24. Shared state sync / CORS fallback
- **Functions:** `fetchVotes`, `refreshVotesQuietly`, `applyServerState`, `migrateLegacyVotes`, `applyStoreMeta`, `directGetObject`, `directPutObject`, `directReadAllVotes`, `directSaveVote`, `packBallotPayload`, `unpackBallotPayload`, `fflateApi`
- **DOM:** none (infra)
- **Packages?** Legacy package vote ids may exist in ballots — ignore for Travis product
- **OH-specific:** Ballot object ids per named traveler; `LEGACY_PROFILE_IDS` Gabby→Gabi; truncated stay id restore list; Blob path `oktoberhouse-madrid-2027-votes.json`
- **Notes:** Quiet poll ≥15s; clientDirect when server cannot reach store

### 25. Presence (joined / booked / canceled)
- **Functions:** `postPresence`, `markJoined`, `setMyTripStatus`, `normalizePresence` (server)
- **DOM:** `[data-trip-status]` on home
- **Packages?** No
- **OH-specific:** None beyond traveler ids
- **API:** `action: "presence"`

### 26. Toast system
- **Functions:** `showToast`
- **DOM:** `#toast`
- **Packages?** No

### 27. Motion / vendors
- **Functions:** `anim`; libs Motion, anime.js, Ola, fflate, Leaflet (CDN/vendor)
- **DOM:** N/A
- **Packages?** No
- **OH-specific:** None
- **Notes:** Respects `prefers-reduced-motion`

### 28. Phone snap decks
- **Functions:** `setupDecks`, `updateDeck`, `deckMetrics`, `deckIndex`, `resetDeck`, `keepScroll`
- **DOM:** `#stayDeck`, `#stayDots`, `#stayPos`, `[data-deck]`; dead package deck ids `pkgDeck`/`pkgDots`/`pkgPos`
- **Packages?** Package deck wiring → **YES — SKIP**

### 29. Packages (combined flight+stay cards) — **SKIP ENTIRELY**
- **Functions:** `renderPackages`, `renderPackagesInner`, `calcPackageSplits`, `openPackageSheet`
- **DOM (orphaned / CSS remnants):** `#packagesGrid`, `#pkgCount`, `#tierPills`, `#pkgSort`, `#pkgDeck`, `#pkgDots`, `#pkgPos`, `[data-open-pkg]`, `view-packages` (not in HTML), `state.tier`, `state.pkgSort`
- **Packages?** **YES — SKIP**
- **OH-specific:** 42 Madrid package combos in `PACKAGES`
- **Notes:** Nav removed from chrome but JS/CSS/data remain; do not port as Travis feature. Vote API still accepts `packageId` alias — ignore for product.

### 30. PWA / meta / branding shell
- **Files:** `index.html` head, `site.webmanifest`, favicons, `og-image.png`
- **Packages?** No
- **OH-specific:** “Oktoberhouse · Madrid Edition”, Rafa & Maia wedding 27–30 May 2027, accent Airbnb-like `#ff385c`, Plus Jakarta Sans

### 31. Data module (`public/data.js`)
- **Exports:** `PROFILES`, `DATE_WINDOWS`, `PHOTOS`, `FLIGHTS`, `STAYS`, `PACKAGES` (**SKIP**), `VENUE`, `ATTRACTIONS`, `RECOMMENDATIONS`, `COUPLE_ROUTES`, `WEDDING_EVENTS`, `TRIP_DAYS`, `ACTIVITY_SLOTS`
- **Packages?** `PACKAGES` → **YES — SKIP**
- **OH-specific:** Entire dataset is Madrid wedding trip — replace wholesale for Travis trips

---

## E. Latest additions (detail for bridge)

### Traveler choices view
| Item | Detail |
|------|--------|
| Entry points | `[data-open-choices]` on home rows, results part strip, feed avatars, round2 voter avatars, settings/roster avatars, card voter avatars |
| Does not | Change `state.profileId` or open Netflix picker |
| Data source | Prefer CORS `directReadBallot`; else in-memory if `votesLoadOk` |
| UI | Tabs Yes/Maybe/No → sections Flights / Stays / Activities with thumbs + live prices |
| Commits | `71ab852` add → `7b54e98` tabs/images/currency → `3dc8295` empty tabs → `8e72d23` harden prices |

### Vote rollback on save failure
| Item | Detail |
|------|--------|
| Where | `castVote` → `enqueueVoteSave` catch |
| Behavior | Restore previous vote/comment/proposedTime (or delete); sync cache; clear `pendingConfirm`; toast; `renderAll`; `fetchVotes` |
| Before rollback | Retries + optional `directSaveVote` when store unavailable |
| Related | Notes also rollback pending note; proposals/round2 re-fetch on fail (less aggressive local revert) |

### Currency in choices
| Item | Detail |
|------|--------|
| Mechanism | Choices prices use `fmt()` → `<span class="amt" data-usd>` |
| Switch | `saveCurrency` → `renderAll` + `rollPrices(prev)` animates all `.amt` including open choices |
| Stay pricing | `getStayCostForNights(st, getSelectedNights()) / groupSize()` with nights label |
| Flight pricing | `f.ppUsd` with “pp” |
| Harden | `choicesCardModel` keeps `priceHtml` separate from escaped `meta` (no double-escape of HTML) |

---

## F. Oktoberhouse-specific content to replace (summary)

| Area | Replace with Travis equivalents |
|------|---------------------------------|
| Branding | Oktoberhouse, Oktober Airlines, Madrid Edition, R&M splash |
| Trip facts | May 2027, TLV↔MAD, group of 7, wedding Castillo de Viñuelas |
| People | Fixed 5 profiles + people weights |
| Copy | Wedding clash, Shabbat/Toledo/Previa, “Maia & Rafa’s pick”, Lin Stars, group wedding contact rate |
| Data | All flights/stays/recs/routes/slots/events/photos |
| Storage keys | `oktober_*` → Travis namespaced keys |
| Blob / ballot store | `oktoberhouse-madrid-2027-*` object layout |
| Packages | Drop entirely |
| Areas | Madrid `AREA_GROUPS` / hoods |
| FX defaults | ILS-centric defaults optional for Travis |

---

## G. Bridge priority suggestion (non-Packages)

1. Identity: profiles, picker, settings, roster, presence  
2. Voting + sync + rollback + CORS fallback pattern  
3. Flights / stays lists + filters + sheets  
4. Currency + live prices pattern  
5. Plan calendar / activities / propose / times  
6. Results rankings + round 2 + schedule  
7. Notes + mentions + activity feed + bell  
8. **Traveler choices view** (latest)  
9. Map mode  
10. Picks / recommendations  
11. Explicitly **do not** port Packages

---

## H. Quick reference: all section `id`s in `index.html`

`splash`, `pickerOverlay`, `profileGrid`, `pickerTravelerForm`, `pickerSkip`, `brandHome`, `notiBellBtn`, `notiBadge`, `currThumb`, `openPickerBtn`, `pDot`, `pName`, `dateStrip`, `view-home`, `homeSub`, `homeCounts`, `homeSummary`, `view-flights`, `pricesAsOfText`, `refreshPricesBtn`, `stopPills`, `fltMostVotedBtn`, `fltVotedOnlyBtn`, `fltCount`, `fltSort`, `flightsList`, `view-stays`, `staysMeta`, `stayCatPills`, `stayMostVotedBtn`, `stayVotedOnlyBtn`, `stayCount`, `staySort`, `stayHoodPills`, `mapAreaNote`, `clearMapArea`, `staysGrid`, `staysMap`, `stayDeck`, `stayDots`, `stayPos`, `staysViewFab`, `view-plan`, `planTabs`, `plan-calendar`, `plan-activities`, `plan-picks`, `view-results`, `votesSub`, `shareSummaryBtn`, `partStrip`, `finalSchedule`, `resTabPills`, `segThumb`, `resFilterPills`, `resMostVotedBtn`, `resVotedOnlyBtn`, `resNoVetoBtn`, `resCount`, `resSort`, `rankList`, `round2Box`, `fxFoot`, `refreshFoot`, `sheetBackdrop`, `sheetContent`, `notiBackdrop`, `notiPanel`, `notiCloseBtn`, `activityFeed`, `choicesBackdrop`, `choicesSheet`, `choicesWho`, `choicesCloseBtn`, `choicesBody`, `toast`
