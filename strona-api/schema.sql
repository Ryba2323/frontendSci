-- Baza zapisów na zamknięte testy ReLeaf (Cloudflare D1, utworzona z --jurisdiction=eu).
-- Trzymamy tylko to, co zbiera formularz: przedział wieku, e-mail, czyj to e-mail, rodzaj telefonu i dowód zgody.
-- Żadnych imion, żadnych danych o zdrowiu, żadnych adresów IP wprost.
-- Czasy to sekundy od 1970 (UTC).

CREATE TABLE IF NOT EXISTS zapisy (
  id            INTEGER PRIMARY KEY,
  email         TEXT    NOT NULL UNIQUE,                                   -- małymi literami
  czyj_email    TEXT    NOT NULL CHECK (czyj_email IN ('wlasny', 'opiekuna')),
  wiek          TEXT    NOT NULL CHECK (wiek IN ('13-15', '16-17', '18-19')),
  telefon       TEXT    NOT NULL CHECK (telefon IN ('iphone', 'android')),
  zgoda_wersja  TEXT    NOT NULL,                                          -- wersja tekstu zgody, którą osoba zaznaczyła
  utworzono     INTEGER NOT NULL,                                          -- chwila zaznaczenia zgody w formularzu
  potwierdzono  INTEGER,                                                   -- NULL, dopóki nikt nie kliknął linku z e-maila
  token_hash    TEXT    NOT NULL UNIQUE,                                   -- SHA-256 tokenu z linku; samego tokenu nie zapisujemy
  ostatni_mail  INTEGER,
  -- poniżej 16 lat zgodę daje opiekun, więc zbieramy wyłącznie jego adres (art. 8 RODO)
  CHECK ((wiek = '13-15') = (czyj_email = 'opiekuna'))
);

-- Licznik prób z jednego adresu IP. Zamiast adresu jest jego odcisk z sekretem (HMAC), wiersze żyją jedną dobę.
CREATE TABLE IF NOT EXISTS proby (
  ip_hash TEXT    NOT NULL,
  kiedy   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS proby_ip ON proby (ip_hash, kiedy);
