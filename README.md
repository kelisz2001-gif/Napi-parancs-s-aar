# Napi parancs & AAR

Telefonos webapp két napi rutinhoz. **Megjelenés: sima szöveg, katonai parancs formában**: egy betűtípus (gépírásos), egy szín, kártyák és ikonok nélkül.

| Fül | Mit mutat |
|---|---|
| **PARANCS** | Napiparancs: 1. Helyzet (mai események) · 2. Feladat (hosszú távú és heti célok, pipálhatók) · 3. Végrehajtás (ütemterv a naptárból) · 4. Jelentés (az esti AAR határideje és állapota) |
| **JELENTÉS** | Esti AAR: a kitűzött célok, alattuk a 4 kérdés (terv · valóság · eltérés oka · legközelebb másképp) |
| **NAPLÓ** | Az elmúlt 28 nap `X`/`.` jelekkel és a korábbi jelentések szövege |
| **BEÁLL.** | Útmutató a parancs összerakásához, emlékeztetők, adatmentés |

Minden adat **csak a telefonodon** (a Safariban) tárolódik, szerver nincs.
A heti célok hétfőnként üresen indulnak, a hosszú távúak megmaradnak.
Este az app magától az AAR fülön nyílik meg, hajnali 4-ig pedig még az előző napot mutatja.

---

## Hogyan jut be az iCloud-naptár?

Egy weboldal nem olvashatja közvetlenül az iCloud-naptárat. Ezt egy iPhone-os **Parancs** végzi el:

```
[Napi brief parancs] ──kiolvassa a mai eseményeket──▶ megnyitja: <app-cím>#cal=<események>
        ▲                                                              │
  07:00-s automatizálás                                       az app eltárolja és
  vagy a főképernyős ikon                                     kirajzolja az idővonalat
```

Soronként egy esemény: `KEZDÉS|VÉGE|EGÉSZ_NAPOS|CÍM`, például `09:00|10:00|Nem|Csapatmegbeszélés`.

> **Fontos:** egy parancs mindig a **Safariban** nyitja meg a linket, nem a kezdőképernyőre tett weboldalban, és a kettő külön tárolót használ. Ezért az appot a Safariban használd, és magát a parancsot tedd a főképernyőre ikonként.
> A Safari törli egy oldal adatait, ha 7 napig nem nyitod meg. Napi használatnál ez nem gond, de hosszabb szünet előtt **exportálj**.

## Beállítás (egyszer kell)

### 1. Közzététel (hogy legyen egy https-es címe)

A repó **privát**, ezért ingyenes fiókkal a GitHub Pages nem működik rajta. Két lehetőséged van:

- **A) GitHub Pages:** tedd a repót publikussá (vagy legyen GitHub Pro-d). Utána *Settings → Pages → Source: GitHub Actions*, és vidd be (merge) ezt az ágat a `main`-be. A cím: `https://kelisz2001-gif.github.io/Napi-parancs-s-aar/`
- **B) Netlify Drop (privát repóval is megy):** nyisd meg a https://app.netlify.com/drop oldalt, és húzd rá az `app/` mappát.

### 2. A „Napi brief” parancs

A lépések az appban, a **Beállítás** fülön vannak, másolható címmel. Röviden:

1. Parancsok → új parancs, a neve pontosan: `Napi brief`
2. *Naptáresemények keresése*: Kezdő dátum · ma van, rendezés kezdő dátum szerint
3. *Ismétlés mindegyikkel* → *Szöveg*: `[Kezdő dátum HH:mm]|[Záró dátum HH:mm]|[Egész napos]|[Cím]`
4. *Szöveg kombinálása*: új sorral
5. *URL-kódolás*
6. *URL-ek megnyitása*: `<app-cím>#cal=` + a kódolt szöveg
7. Tedd a parancsot a főképernyőre

Az iOS-es menüpontok magyar neve eltérhet attól, amit fent írtam. Az angol nevek zárójelben szerepelnek az appban.

### 3. Emlékeztetők

Parancsok → **Automatizálás**:
- reggel (pl. 07:00): *Napszak* → *Futtatás azonnal* → **Napi brief** parancs futtatása
- este (pl. 21:00): *Napszak* → *Futtatás azonnal* → **URL-ek megnyitása**: `<app-cím>#aar`

---

## Felépítés

```
app/
  index.html            felület (4 fül)
  styles.css            sötét/világos téma a telefon beállítása szerint
  app.js                logika: célok, naptár-import (#cal=), AAR, napló
  sw.js                 offline gyorsítótár
  manifest.webmanifest  PWA-adatok, ikonok
```

Helyi kipróbálás: `cd app && python3 -m http.server 8000`, majd nyisd meg: http://localhost:8000/#cal=09:00%7C10:00%7CNem%7CTeszt
