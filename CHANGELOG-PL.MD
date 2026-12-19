# Historia zmian

*(English is the primary version of this document: [CHANGELOG.md](CHANGELOG.md).)*

Format według [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/). Wpis oznaczają
numer wersji, data trafienia zmiany do gałęzi głównej oraz skrócony identyfikator
commita. Hash pojawia się z jednym wpisem opóźnienia, bo commit nie zna własnego.

## Niewydane

### Dodane

- **Serwer MCP sterujący emulatorem bez przeglądarki** (`tools/mcp/`). Klient LLM, na
  przykład Claude Code, może uruchomić prawdziwy ROM, wpisywać tekst i naciskać klawisze,
  czytać ekran, oglądać rejestry i pamięć, wywoływać przerwania oraz czytać i zmieniać kartę
  w `A:`, co pozwala automatyzować testy ROM-u i obrazów kart. Opis w `tools/mcp/README.md`.
  Wtyczka (`POFO_MCP_PLUGIN`) może dodać narzędzia i podłączyć kartę rozszerzeń przed resetem.

### Zmienione

- **Proxy modemu sprawdza, która strona o coś prosi.** `tools/ws-tcp-proxy.mjs` wpuszcza
  tylko `https://portfoliator.atari.org.pl`, `localhost` i `127.0.0.1`, więc otwarta
  przypadkiem strona nie dosięgnie celów z `--allow`. Jeśli Portfoliator stoi gdzie
  indziej, dopisz adres przez `--origin`.

### Poprawione

- Plik obrazu karty większy niż 16 MB jest odrzucany zamiast wczytywany, a „Dodaj plik” odrzuca
  plik większy niż wolne miejsce na karcie, zanim go przeczyta.
- Uszkodzony wpis pliku, który podaje rozmiar kilku GB, nie każe już panelowi karty
  rezerwować tyle pamięci.

## 1.05 — 2026-12-18

### Poprawione

- **Karty 256 KB zrobione tutaj działają z `UPDATE.COM`.** Karta 256 KB utworzona
  w panelu karty zatrzymywała Portfolio przy pierwszym użyciu z załadowanym
  `UPDATE.COM`: `UPDATE.COM` wypisywał `Set:01 Got:F6` i maszyna stawała. Po każdym
  dostępie do karty większej niż 128 KB `UPDATE.COM` sprawdza, czy każda strona nosi
  swój numer, który `FORMAT` z ROM-u zapisuje na początku każdej strony poza pierwszą.
  Panel zostawiał ten sektor pusty. Teraz zapisuje numer, a kartom 256 KB z wcześniejszych
  wersji dopisuje go, gdy tylko strona je wczyta. Ten sektor nigdy nie trzyma danych.
- **Panel karty czyta i zapisuje karty 256 KB tak, jak Portfolio z `UPDATE.COM`.**
  DIP-DOS rozkłada drugą połowę karty 256 KB na dwa sposoby. Bez `UPDATE.COM` jego
  własny sterownik i BIOS różnie liczą geometrię karty: ostatni sektor pierwszej połowy,
  `1FE00h`, nie jest używany nigdy, a z 256 000 bajtów, które podaje `CHKDSK`, dostępne
  jest tylko 255 488. `UPDATE.COM` poprawia tę arytmetykę i używa wszystkich
  256 000 bajtów. Od połowy karty oba układy różnią się o jeden sektor. Panel znał tylko
  pierwszy, więc plik z drugiej połowy karty zapisanej z `UPDATE.COM` pobierał się
  z danymi przesuniętymi o 512 bajtów. Tak samo plik dodany z panelu czytał się źle na
  Portfolio z `UPDATE.COM`. Emulowane Portfolio przez cały czas działało dobrze:
  wykonuje ROM i `UPDATE.COM` takimi, jakie są. Dziękujemy x86vet, który zgłosił
  przesunięty sektor i wskazał `UPDATE.COM`.
- **Dźwięk wraca po uśpieniu komputera.** Na Macu, w Safari i w Chrome, zamknięcie
  klapki potrafiło zostawić emulator bez dźwięku, a wyłączenie i włączenie dźwięku
  w ustawieniach nie pomagało; pomagało dopiero przeładowanie strony. Przeglądarka po
  uśpieniu potrafi zostawić dźwięk strony zatrzymany, grający z zegarem, który stoi,
  albo grający na pozór normalnie, choć nic nie dociera do głośnika, a emulator wciąż
  grał przez niego. Teraz zauważa, że komputer spał, i uruchamia dźwięk od nowa: od
  razu albo, jeśli przeglądarka chce najpierw gestu, przy najbliższym naciśnięciu
  klawisza lub kliknięciu. Wyłączenie i włączenie dźwięku w ustawieniach też zawsze
  uruchamia go od nowa. Dziękujemy szymonu, który to zgłosił i przetestował poprawkę,
  oraz Markowi Pająkowi, który również przetestował ją na Macu.

### Dodane

- **Pole „Karta zapisywana z UPDATE.COM”** pod każdą kartą 256 KB w panelu karty,
  w obu slotach. Mówi panelowi, w którym z dwóch układów jest karta.
  - Nowa karta ma je odznaczone.
  - Obraz karty wczytany z pliku ustawia je według tego, co jest na karcie, jeśli
    da się to z niej odczytać. Notka pod polem mówi, na co wygląda karta.
  - Ustawienie zapamiętuje się razem z kartą, w przeglądarce i w zapisanych stanach.
  - Kiedy emulowane Portfolio ma załadowany `UPDATE.COM`, a pole jest odznaczone, albo
    odwrotnie, mówią o tym panel karty i pasek stanu.

### Uwaga dla użytkowników

- Karty zapisane przed 1.05 wracają z odznaczonym polem, czyli tak, jak panel czytał je
  do tej pory. Jeśli Twoja była zapisywana na Portfolio, które ładuje `UPDATE.COM`,
  zaznacz pole; notka pod nim mówi, na który układ wygląda karta. Zmiana pola niczego na
  karcie nie przesuwa, zmienia tylko sposób, w jaki panel ją czyta.
- Projekt nie rozpowszechnia `UPDATE.COM`.

## 1.04 — 2026-12-06 — `03d2c78`

### Dodane

- **Drugi HPC-104, czyli 636 KB pamięci.** W części HPC-104 panelu karty jest nowy
  przełącznik **Drugi HPC-104 (tylko pamięć)**: drugi moduł z przełącznikiem
  w pozycji 2, którego 256 KB leży tuż za pamięcią pierwszego. Po **Zimnym starcie** BIOS
  liczy 636 KB, `CHKDSK` pokazuje 651 264 bajty pamięci zamiast 389 120, a dysk `C:`
  rośnie z 94 208 do 158 720 bajtów. Emulowana jest sama pamięć modułu: napęd `B:`
  zostaje na pierwszym, bo nie wiadomo, jak dwa sloty kart dzieliłyby szynę. Pamięć
  drugiego modułu zapisuje się w przeglądarce i w zrzutach stanu tak jak pamięć pierwszego;
  zrzuty z wcześniejszych wersji wczytują się bez niej.
- **`tools/memtest.com`, test pamięci modułów HPC-104.** Program DOS-owy (1107 bajtów),
  który sprawdza pamięć modułów procesorem samego Portfolio, od `1F000h` do miejsca,
  w którym BIOS kończy liczenie, i niczego przy tym nie niszczy: w tej pamięci leży dysk
  `C:`, więc każdy bajt najpierw odkłada, a potem oddaje. Najpierw wpisuje numer do
  każdego kilobajta i czyta je dopiero, gdy wszystkie są zapisane, co łapie moduł
  odpowiadający pod cudzymi adresami. Potem przepuszcza każdy bajt przez March C-,
  wzorce 55h/AAh i test adresu w adresie. Wypisuje pierwszy błędny adres razem z tym, co
  zapisał i co odczytał. Z dwoma modułami trwa około 74 sekund czasu Portfolio, z jednym
  37. Działa także na prawdziwym Portfolio.
- **Podkatalogi na kartach pamięci.** Panel karty ma przycisk **Nowy katalog…**.
  Kliknięcie nazwy katalogu wchodzi do niego, a `..` albo krok ścieżki nad listą wraca
  wyżej. **Dodaj pliki…**, **pobierz** i **usuń** działają w katalogu, który pokazuje
  lista, więc pliki nie muszą już trafiać do katalogu głównego, który mieści tylko 32,
  64 albo 128 pozycji, zależnie od karty. Podkatalog rośnie o klaster, kiedy się
  zapełni. **Usuń** przy katalogu kasuje go z całą zawartością, po pytaniu, w którym
  pada, ile to plików i katalogów. Katalogi założone tutaj mają ten sam układ co
  założone DIP-DOS-owym `MD`. Sprawdzone w obie strony na emulowanej maszynie: DIP-DOS
  listuje, czyta, sprawdza i usuwa je poleceniami `DIR`, `TYPE`, `CHKDSK` i `RD`, a panel
  odczytuje to, co zapisały DIP-DOS-owe `MD` i `COPY`.

### Poprawione

- **Wyłączenie i ponowne włączenie HPC-104 nie gubi już jego pamięci.** Emulator
  zapominał pamięć modułu przy jego wyłączeniu, a po ponownym włączeniu przywracał ją
  w stanie z chwili wczytania strony albo jako zera. Przy najbliższym zapisie ta kopia
  zastępowała zapisaną w przeglądarce. Po przeliczeniu pamięci w niej leży dysk `C:`,
  więc znikały razem z nią jego pliki.
- **Licznik plików w panelu karty liczy tylko pliki.** Wcześniej wliczał też katalogi
  i etykietę woluminu.

## 1.03 — 2026-11-29 — `48b908f`

### Poprawione

- **Ctrl-Alt-Del nie czeka już do dwóch minut i nie zeruje zegara.** BIOS rozróżnia
  rodzaje restartu po bicie 7 portu `8051h`, który oznacza ASIC jako zainicjowany: BIOS
  ustawia go sam przy starcie, a kasuje go tylko przycisk Reset albo utrata zasilania.
  Emulator, za MAME, brał ten bit z własnego zatrzasku wybudzenia, więc Ctrl-Alt-Del szło
  ścieżką przycisku Reset: BIOS czekał na najbliższy takt zegara, a ten w trybie wolnym
  może przyjść dopiero po 128 sekundach, i cofał godzinę do północy. W pomiarze pytanie
  o datę pojawiło się po 102 sekundach. Teraz pojawia się od razu, a zegar biegnie dalej.
  Program, który restartuje maszynę skokiem na `FFFF:0000`, dostaje programowy zimny
  start, jak na Portfolio, a nie ciepły restart.
- **Bit 3 portu `8050h` wstrzymuje NMI zegara.** BIOS kasuje go na czas odczytu godziny
  i w drodze do trybu OFF, żeby NMI nie zmieniło czasu w połowie odczytu; `CLI` NMI nie
  zatrzymuje. Emulator brał ten bit za włącznik przerwania z portu rozszerzeń i NMI
  przepuszczał zawsze, więc odczyt godziny mógł, rzadko, wyjść o jeden takt nie tak. NMI
  zegara, które przyjdzie przy skasowanym bicie, czeka teraz i wchodzi, gdy bit wróci.
  Przerwania z portu rozszerzeń ten bit już nie maskuje: na płycie omija ono ASIC.
- **Porty `8050h` i `8051h` czytają się tak, jak je zapisano.** Odczyt `8050h` zwracał
  oczekujące przerwania, jak w MAME, a ROM po zmianie jednego bitu zapisuje tę wartość
  z powrotem, co mogło na chwilę wyłączyć przerwanie klawiatury. W `8051h` bit 1 to
  rozmiar karty, a nie przełącznik zewnętrznego ROM-u: po zapisie `82h` przy starcie
  okno ROM-u aplikacji czytało się jako zera aż do następnego zapisu.

Wszystkie trzy pochodzą z książki x86vet *Undocumented Atari Portfolio — Technical
Reference Supplement* (2025) i każda została sprawdzona w kodzie ROM-u. Na Portfolio ich
nie sprawdzano. Zapisy stanu z wcześniejszych wersji wczytują się bez zmian.

## 1.02 — 2026-11-20 — `fb3b254`

### Dodane

- **Nagrywanie.** Nowy przycisk **Nagrywanie** na pasku zapisuje obraz i dźwięk emulatora
  do pliku wideo prosto ze strony, bez programu do przechwytywania ekranu. Kadr to ekran
  z obudową albo sam ekran, w rozdzielczości panelu, z siatką punktów, kontrastem
  i bezwładnością dokładnie takimi jak na stronie, bez kursora i bez reszty strony. W trakcie
  nagrywania przycisk pokazuje upływający czas, a kliknięcie go kończy nagranie i pobiera
  plik: WebM w Chrome, Edge i Firefoksie, MP4 w Safari. Dźwięk nagrywa się taki, jaki
  słychać, i można go włączyć w połowie. Na czas nagrania skala obrazu jest zablokowana.

### Poprawione

- **Zegar Portfolio to NMI, a alarmy terminarza dzwonią.** Tik zegara szedł jako
  przerwanie maskowalne z wektorem `08h`, tak jak w MAME; na Portfolio to przerwanie
  niemaskowalne. Obsługa NMI w ROM-ie sama woła `INT 08h`, a potem robi to, czego
  `INT 08h` nie robi: dzwoni należnym alarmem, odlicza czas do samoczynnego wyłączenia
  i woła `INT 1Ch`. Wszystko to było pomijane, więc alarm z terminarza (Diary) nigdy nie
  zadzwonił — a że BIOS tamto przerwanie maskowalne zostawia wyłączone, godzina przy
  znaku zachęty przeważnie stała: pięć minut w `TIME` wychodziło jako trzy, a na stronie,
  gdzie pole zegara startowało w dodatku odznaczone, czas prawie w ogóle nie płynął. Teraz czas
  idzie w krok z maszyną, a alarm ustawiony w terminarzu dzwoni, pokazuje okno z treścią
  wpisu i robi to nawet przy wyłączonej maszynie — włącza ją sam, jak na sprzęcie.
  W wolnym trybie zegara alarm dzwoni przy takcie, który zastanie go w ciągu najbliższych
  70 sekund, do minuty przed czasem albo po nim; to arytmetyka samego ROM-u. Dziękuję
  użytkownikowi forum, który to wskazał, razem z trzema kolejnymi punktami.
- **Porty `8040h` i `8041h`.** `8040h` oddaje liczbę taktów 2 Hz od ostatniego NMI
  zegara, którą BIOS dodaje do czasu trzymanego w pamięci; `8041h` ma dwa bity, mówiące,
  czy maszyna włączyła się od klawisza, czy od zegara, a jego odczyt potwierdza NMI.
  Wcześniej oba czytały się jak jeden szesnastobitowy licznik.
- **W trybie OFF zegar idzie dalej.** Co 128 sekund budzi BIOS na kilka milisekund,
  żeby przesunąć czas i sprawdzić alarm, po czym maszyna znów się wyłącza; strona przez
  cały ten czas pozostaje ciemna. Do 1.00 przy wyłączonej maszynie czas stał.
- **Wyjęcie karty w trakcie odczytu zgłasza `INT 15h`.** Wyjęcie karty ze slotu `A:`,
  kiedy BIOS ją czyta, kończy teraz odczyt komunikatem `Data error reading drive A:`,
  przez obsługę w samym ROM-ie, zamiast czytać dalej z karty, której już nie ma. Przy
  znaku zachęty nic się nie dzieje, jak dotąd. Slot `B:` tego przerwania nie zgłasza.
- **Dziennika portów w Inspektorze nie dało się zobaczyć w działaniu.** Przy otwartym
  oknie żaden klawisz nie docierał do Portfolio, a maszyna czekająca przy znaku zachęty
  nie dotyka żadnego portu, więc dziennik mówił tylko, że dostępów nie było. Teraz
  klawisze trafiają do Portfolio także przy otwartym Inspektorze, chyba że kursor stoi
  w którymś z jego pól tekstowych; `Esc` zamyka okno. Pierwszy wiersz dziennika nie
  pokazuje już ujemnej liczby cykli.
- **Surowe obrazy ROM krótsze od karty.** Rozszerzenie ROM w rodzaju tego z podręcznika
  technicznego Atari ma kilkaset bajtów. Wgrane przez *Wgraj obraz…* powtarzało się w oknie
  karty co kilkaset bajtów, więc program czytający za swoim końcem trafiał znowu na własny
  początek. Teraz taki obraz jest dopełniany bajtami `FFh` do układu, w który zostałby
  wypalony (32, 64, 128 albo 256 KB) — tak czyta się niezapisane miejsce w EPROM-ie. Krótka
  karta zapamiętana już w przeglądarce dopełnia się przy wczytaniu strony. Okno karty nazywa
  taką kartę rozszerzeniem ROM ze słowem rozpoznawczym, zamiast zgłaszać nierozpoznany format.

### Zmienione

- **Samoczynne wyłączanie należy do BIOS-u.** Było odwzorowane jako licznik w układzie
  ASIC; w rzeczywistości odliczanie siedzi w obsłudze NMI w ROM-ie i kończy się trybem
  OFF, tym samym co po poleceniu `OFF`. Z zewnątrz nic się nie zmienia — ekran gaśnie po
  128–256 sekundach bez klawisza, a dowolny klawisz przywraca sesję — ale ustawienie
  nazywa się teraz **System → Samoczynne wyłączanie**, dłuższe opcje mają poprawnie
  podane czasy (ok. 6–9 i 15–17 minut), a przy wyłączonej maszynie zegar chodzi dalej.
  **System → Zegar Portfolio**, dawniej *Przerwanie zegara systemowego*, zatrzymuje
  cały zegar, razem z godziną i alarmami. Teraz jest domyślnie zaznaczony.

### Uwaga dla użytkowników

- Pole zegara startowało dawniej odznaczone i większość zapisanych ustawień niesie to
  bez niczyjego wyboru, więc wcześniejszy wybór nie przechodzi: zegar startuje
  zaznaczony. Odznacz go ponownie, jeśli naprawdę chcesz, żeby czas stał.
- Zrzut stanu zapisany w 1.00 wczytuje się jak dotąd. Maszyna zapisana
  w czasie uśpienia wraca obudzona, przy znaku zachęty. Ustawienia zegara i wyłączania
  obowiązują te, które strona ma teraz, a nie te zapisane w zrzucie.

## 1.00 — 2026-11-11 — `9d72f4f`

Pierwsze wydanie publiczne.

### Dodane

- **Atari Portfolio w przeglądarce.** Czysty JavaScript i moduły ES, bez kroku budowania
  i bez kodu po stronie serwera: oryginalny ROM uruchamia się do promptu DIP-DOS 2.11,
  z wbudowanymi aplikacjami, klawiaturą, autorepetycją, dźwiękiem i zarządzaniem energią
  (uśpienie, polecenie OFF, zimny start). Pliki ROM są Twoje; czyta je Twój komputer,
  a przeglądarka je zapamiętuje.
- **Procesor liczony co do taktu.** Rdzeń 8088 jest przeniesieniem rdzenia z MartyPC,
  sprawdzonym wobec nagrań SingleStepTests i wobec kilkuset czasów zmierzonych na
  prawdziwym Portfolio, które zestaw testów trzyma jako wzorce.
- **Ekran taki, jak pokazuje go panel.** Sterownik HD61830 z jego czasami, rejestr
  kontrastu, bezwładność panelu z wyborem czterech kształtów narastania, siatka punktów
  i grafika obudowy w czterech powiększeniach.
- **Karty pamięci.** Karty w slocie A: — tworzone, wgrywane, pobierane i edytowane plik po
  pliku ze strony — oraz drugi slot B: z rozszerzeniem pamięci HPC-104. Karta może być
  rozszerzeniem ROM albo uruchamiać maszynę.
- **Strona karty EPROM** (`eprom.html`), która z plików i katalogów składa obraz od 128 KB
  do 1 MB dla programatora, po jednym banku 128 KB na dysk, w układzie konwertera
  z Atari ST, którym robiono te karty.
- **Port rozszerzeń.** Interfejs równoległy HPC-101 z drukowaniem do pliku i protokołem
  przesyłania plików Portfolio oraz interfejs szeregowy HPC-102 — terminal, prawdziwy
  port RS-232 przez Web Serial, wirtualny modem z wybieraniem tonowym i połączenie
  null-modem między dwiema kartami przeglądarki.
- **Stan maszyny.** Trzy gniazda zrzutów w przeglądarce i plik `.pofostate`, niosące całą
  maszynę — procesor w połowie rozkazu, ekran, karty, wpięty sprzęt — podczas gdy pamięć
  podtrzymywana bateryjnie z dyskiem C: zapisuje się sama.
- **Inspektor** z rejestrami, deasemblerem, pamięcią, dziennikiem portów, pułapkami na
  adresy i porty oraz krokowaniem; do tego podgląd `PERMDATA.DAT`, czyli tego, co
  Portfolio pamięta o sobie.
- **Polski i angielski**, przełączane w locie, z pytaniami i komunikatami w oknie strony,
  datami zawsze w zapisie RRRR-MM-DD i liczbami zawsze z kropką dziesiętną.
- **Zestaw testów** uruchamiany z Node (`node tools/run-tests.mjs`), z rdzeniem emulatora
  dostępnym bez przeglądarki w `tools/pofo-headless.mjs`.
