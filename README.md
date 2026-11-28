# Napi parancs & AAR

Telefonos webapp (PWA) két napi rutinhoz:

| Fül | Mit csinál |
|---|---|
| ☀ **Reggel** | Reggeli brief: a mai Google Naptár-eseményeid idővonalon, a „most” jelzéssel és a következő esemény idejével |
| ✎ **Este** | AAR (After Action Review) 4 kérdéssel: Mi volt a terv? · Mi történt valójában? · Miért volt eltérés? · Mit csinálok legközelebb másképp? |
| ☰ **Napló** | 4 hetes áttekintő (melyik napon van kész AAR) és a korábbi AAR-ok |
| ⚙ **Beállítás** | Naptár-csatlakozás, emlékeztetők, adatmentés |

Az AAR-ok **csak a telefonodon** tárolódnak, szerver nincs. A Naptárhoz csak olvasási jog kell.
Este az app magától az AAR fülön nyílik meg, hajnali 4-ig pedig még az előző napot mutatja.

---

## Beállítás (egyszer kell)

### 1. Közzététel (hogy legyen egy https-es címe)

A repó **privát**, ezért ingyenes fiókkal a GitHub Pages nem működik rajta. Két lehetőséged van:

- **A) GitHub Pages:** tedd a repót publikussá (vagy legyen GitHub Pro-d). Utána *Settings → Pages → Source: GitHub Actions*, és vidd be (merge) ezt az ágat a `main`-be. A `.github/workflows/pages.yml` minden pushnál kiteszi az `app/` mappát. A cím: `https://kelisz2001-gif.github.io/Napi-parancs-s-aar/`
- **B) Netlify Drop (privát repóval is megy):** nyisd meg a https://app.netlify.com/drop oldalt, és húzd rá az `app/` mappát. Kapsz egy `https://….netlify.app` címet.

### 2. Google Client ID (a naptárhoz)

1. https://console.cloud.google.com → hozz létre egy új projektet (pl. „Napi parancs”).
2. *APIs & Services → Library* → **Google Calendar API** → *Enable*.
3. *APIs & Services → OAuth consent screen* → User type: **External** → töltsd ki a nevet és az e-mailt. A *Test users* résznél **add hozzá a saját Gmail-címedet**.
4. *APIs & Services → Credentials → Create credentials → OAuth client ID*
   - Application type: **Web application**
   - *Authorized JavaScript origins*: az 1. lépésben kapott cím, **csak a domain**, például `https://kelisz2001-gif.github.io` vagy `https://valami.netlify.app`.
5. Másold ki a **Client ID**-t (`…apps.googleusercontent.com`), és illeszd be az appban: *Beállítás → Client ID → Csatlakozás*.

> Mivel az app „Testing” módban marad, a Google a bejelentkezéskor figyelmeztet, hogy nincs ellenőrizve. A saját appodnál ez rendben van: *Folytatás*.

### 3. Telefonra telepítés

- **iPhone (Safari):** nyisd meg a címet → Megosztás gomb → *Főképernyőhöz adás*
- **Android (Chrome):** nyisd meg a címet → ⋮ menü → *Alkalmazás telepítése* / *Hozzáadás a kezdőképernyőhöz*

### 4. Emlékeztetők

*Beállítás → Emlékeztetők*: add meg a reggeli és az esti időpontot, majd:
- **Google Naptár gomb:** megnyílik egy kitöltött, naponta ismétlődő esemény. Mentsd el. Az értesítés idejét a Naptárban tudod állítani.
- **.ics fájl:** iPhone-on közvetlenül hozzáadhatod a Naptárhoz. Pontosan a megadott időpontban riaszt.

Az eseményben benne van az app linkje, így az értesítésből egy koppintással megnyitod.

---

## Felépítés

```
app/
  index.html            felület (4 fül)
  styles.css            sötét/világos téma a telefon beállítása szerint
  app.js                logika: naptár (Google Identity Services + Calendar API), AAR, napló, emlékeztetők
  sw.js                 offline gyorsítótár
  manifest.webmanifest  PWA-adatok, ikonok
```

Helyi kipróbálás: `cd app && python3 -m http.server 8000` → http://localhost:8000. A naptárhoz ilyenkor a `http://localhost:8000` címet is fel kell venni az engedélyezett originek közé.
