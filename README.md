# IMP Weekly Board

Mobilna aplikacja PWA dla użytkowników `IMP-1`–`IMP-15`. Interfejs aplikacji jest w języku angielskim.

## Co zawiera

- logowanie numerem IMP i 6-cyfrowym PIN-em;
- widoki `Today`, `My Tasks`, `Week` i `Team` (tablica planowania + urlopy);
- dodawanie, edycję, miękkie usuwanie i szybką zmianę statusu;
- przypisywanie wielu użytkowników;
- role `member` i `admin`;
- Supabase Auth, Postgres, RLS i Realtime;
- instalację na ekranie startowym Android/iPhone;
- automatyczne wdrożenie na GitHub Pages.

## Jak działa PIN

Użytkownik widzi wyłącznie `IMP-7` i PIN. Aplikacja technicznie mapuje login na ukryty adres `imp-7@imp-board.invalid` i używa Supabase Auth. Ten adres nie jest wyświetlany i nie służy do korespondencji.

PIN ma dokładnie 6 cyfr. Nie publikuj pliku `credentials.csv`.

## Stan konfiguracji Supabase

Jeżeli plik `supabase/schema.sql` został już wykonany i pojawił się komunikat `Success. No rows returned`, nie uruchamiaj go ponownie.

## 1. Klucze Supabase

W Supabase otwórz `Project Settings -> API Keys` i skopiuj:

- `Project URL`, np. `https://abcdefgh.supabase.co`;
- `Publishable key`, zaczynający się od `sb_publishable_`;
- `Secret key`, zaczynający się od `sb_secret_`.

`Publishable key` będzie używany w aplikacji i może znaleźć się w GitHub Secrets. `Secret key` jest kluczem uprzywilejowanym: używaj go wyłącznie lokalnie do tworzenia kont i resetowania PIN-ów. Nie umieszczaj go w kodzie frontendu ani w GitHub Pages.

## 2. Utwórz użytkowników IMP-1–IMP-15

Zainstaluj Node.js 22 LTS, rozpakuj projekt i otwórz terminal w katalogu zawierającym `package.json`.

```bash
npm install
```

### Windows PowerShell

```powershell
$env:SUPABASE_URL="https://TWOJ-PROJEKT.supabase.co"
$env:SUPABASE_SECRET_KEY="sb_secret_TUTAJ_PELNY_KLUCZ"
npm run create-users
```

### macOS / Linux

```bash
SUPABASE_URL="https://TWOJ-PROJEKT.supabase.co" \
SUPABASE_SECRET_KEY="sb_secret_TUTAJ_PELNY_KLUCZ" \
npm run create-users
```

Skrypt utworzy 15 kont i zapisze `credentials.csv`. Konta `IMP-1` i `IMP-2` otrzymają rolę `admin`, pozostałe rolę `member`.

Przechowaj PIN-y w bezpiecznym miejscu, przekaż je użytkownikom indywidualnie, a następnie usuń `credentials.csv`.

## 3. Test lokalny

Skopiuj `.env.example` jako `.env` i wpisz:

```env
VITE_SUPABASE_URL=https://TWOJ-PROJEKT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_TUTAJ_PELNY_KLUCZ
VITE_LOGIN_DOMAIN=imp-board.invalid
```

Uruchom:

```bash
npm run dev
```

## Aktualizacja do v3.2 (historia zmian zadań)

Przed wdrożeniem v3.2 uruchom raz w Supabase (`SQL Editor`) plik `supabase/migration_v3_2_task_history.sql`. Można go bezpiecznie uruchomić ponownie.

Migracja:
- naprawia trwałe usuwanie zadań z kosza (wcześniej kończyło się błędem klucza obcego w `activity_log`);
- przestaje zapisywać zapisy bez żadnej zmiany;
- zaczyna zapisywać dodanie i usunięcie osób przypisanych do zadania.

Historia jest widoczna w formularzu edycji zadania (sekcja **History**). Zmiany sprzed migracji też się pokażą, poza zmianami przypisanych osób.

## Aktualizacja do v3.3 (prywatność urlopów)

Przed wdrożeniem v3.3 uruchom raz w Supabase (`SQL Editor`) plik `supabase/migration_v3_3_leave_privacy.sql`. Można go bezpiecznie uruchomić ponownie.

Po migracji:
- wszyscy widzą, **kto i kiedy** jest nieobecny (to jest potrzebne do planowania);
- **rodzaj urlopu** (np. chorobowy) i **notatkę** widzą tylko admini i sama osoba, a pozostali widzą „Absent”;
- zwykły użytkownik może dodawać i edytować tylko własne urlopy, a admin urlopy wszystkich;
- aplikacja czyta urlopy z widoku `leave_calendar`, a tabelę `leave_periods` może czytać tylko admin i właściciel wpisu.

Aplikacja działa też przed uruchomieniem migracji, wtedy jeszcze bez ukrywania danych.

## Aktualizacja do v3.4 (powiadomienia push)

Powiadomienia wysyła funkcja Supabase Edge Function `send-push` (`supabase/functions/send-push/`). Aplikacja wywołuje ją zaraz po zapisaniu zmiany. Funkcja bierze nowe wpisy z historii zadań, ustala, kogo dotyczą, i wysyła powiadomienie na telefony tych osób. Każda zmiana jest ogłaszana co najwyżej raz.

Kto dostaje powiadomienie:
- osoba przypisana do zadania albo z niego usunięta;
- wszyscy przy zadaniu, gdy zmieni się jego termin lub godzina, gdy ktoś je zacznie, skończy, zablokuje albo przeniesie do kosza;
- nigdy autor zmiany.

Konfiguracja (raz):
1. W Supabase (`SQL Editor`) uruchom `supabase/migration_v3_4_push_notifications.sql`. Można go uruchomić ponownie.
2. Na supabase.com wejdź w **Account → Access Tokens** i utwórz token.
3. Na GitHubie wejdź w **Settings → Secrets and variables → Actions** i dodaj dwa sekrety repozytorium:
   - `SUPABASE_ACCESS_TOKEN` – token z kroku 2;
   - `VAPID_PRIVATE_KEY` – klucz prywatny pasujący do `VAPID_PUBLIC_KEY` w `src/lib/push.ts`. **Nie wpisuj go do kodu.**
4. Workflow **Deploy push notifications** wdraża funkcję i zapisuje klucz w jej sekretach. Uruchamia się sam po każdej zmianie w `supabase/functions/`, a ręcznie: zakładka **Actions → Deploy push notifications → Run workflow**.

Nowy klucz VAPID (np. po wycieku) wygenerujesz poleceniem `npx web-push generate-vapid-keys`. Klucz publiczny wpisz w `src/lib/push.ts` i `supabase/functions/send-push/index.ts`, a prywatny w sekret `VAPID_PRIVATE_KEY`. Po zmianie klucza każdy musi ponownie włączyć powiadomienia.

Na telefonie: dzwonek u góry ekranu → **Turn on** → **Send test**. Na iPhonie (iOS 16.4 lub nowszy) powiadomienia działają tylko w aplikacji dodanej do ekranu głównego. Wylogowanie wyłącza powiadomienia na danym telefonie.

## Testy i struktura kodu

```bash
npm test
```

```bash
npm run typecheck
```

Testy sprawdzają logikę dat: dyżury i zadania przez noc, zadania wielodniowe, zmianę czasu letniego/zimowego, początek tygodnia. Uruchamiają się automatycznie przy każdym pull requeście i przed każdym wdrożeniem.

- `src/App.tsx` – stan ekranu, nawigacja i zapisywanie zmian;
- `src/hooks/useBoardData.ts` – ładowanie danych i synchronizacja przez Realtime;
- `src/data/api.ts` – wszystkie zapytania do Supabase;
- `src/lib/` – logika zadań i dat (z testami), kompresja zdjęć, stałe;
- `src/components/` – widoki i formularze;
- `supabase/functions/send-push/` – wysyłanie powiadomień (`notify.ts` to treść powiadomień, testowana w `src/lib/notify.test.ts`).

## 4. Publikacja na GitHub Pages

1. Utwórz repozytorium, np. `imp-weekly-board`.
2. Wgraj zawartość katalogu projektu — plik `package.json` musi znajdować się w głównym katalogu repozytorium.
3. Otwórz `Settings -> Secrets and variables -> Actions`.
4. Dodaj:
   - `VITE_SUPABASE_URL` — Project URL;
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — klucz `sb_publishable_...`.
5. Nie dodawaj `sb_secret_...` do GitHub.
6. Otwórz `Settings -> Pages` i jako `Source` wybierz `GitHub Actions`.
7. Wyślij pliki do gałęzi `main`.

Workflow `.github/workflows/deploy.yml` zbuduje i opublikuje aplikację.

## 5. Instalacja na telefonie

### Android / Chrome

Otwórz aplikację, menu przeglądarki, następnie `Install app` lub `Add to Home screen`.

### iPhone / Safari

Otwórz aplikację w Safari, wybierz `Share`, następnie `Add to Home Screen`.

## Reset PIN-u

### Windows PowerShell

```powershell
$env:SUPABASE_URL="https://TWOJ-PROJEKT.supabase.co"
$env:SUPABASE_SECRET_KEY="sb_secret_TUTAJ_PELNY_KLUCZ"
npm run reset-pin -- IMP-7 123456
```

Nowy PIN musi mieć dokładnie 6 cyfr.

## Bezpieczeństwo

- `sb_publishable_...` jest przeznaczony do aplikacji klienckiej; dostęp do danych ograniczają polityki RLS.
- `sb_secret_...` ma dostęp uprzywilejowany. Nie zapisuj go w `.env` używanym przez Vite, repozytorium ani GitHub Pages.
- Frontend nigdy nie otrzymuje klucza secret.


## Version 2.0

Tasks can be edited by tapping the task card or the explicit **Edit** button. The edit form supports title, description, date, times, owner, status, priority, and assigned users. Changes are saved to Supabase and synchronized through Realtime.

## v2.4 database migration

Before deploying v2.4, run `supabase/migration_v2_4.sql` once in Supabase Dashboard → SQL Editor.
It adds cross-midnight/multi-day task dates and the `leave_periods` table.

## v2.5 migration

Before deploying v2.5, run `supabase/migration_v2_5.sql` once in the Supabase SQL Editor. It adds the explicit `Task`, `Duty`, and `Stand By` entry types used by the weekly Board.

## v2.6 — separate Duty / Stand By

Before deployment, run `supabase/migration_v2_6.sql` once in Supabase SQL Editor.
Duty and Stand By are created from the Board using the dedicated **Add Duty / Stand By** button. They are stored in `public.shifts`, always default to 07:30–07:30, and the end date is automatically the next day.


## v2.6.1 shift display fix

Duty and Stand By are stored in `shifts` and displayed on the Board only on `start_date`. A shift starting on 22 July at 07:30 and ending on 23 July at 07:30 therefore belongs to the 22 July cell. This avoids false conflicts between consecutive 24-hour shifts.


## v2.7 - Task photos

Before deploying v2.7, run `supabase/migration_v2_7_task_photos.sql` once in Supabase SQL Editor.
The migration creates a private `task-images` Storage bucket and adds `tasks.image_path`.
Each task can have one photo. Images are compressed in the browser to WebP (max 1600 px, target <= 2 MB) before upload.
