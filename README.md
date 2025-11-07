# Polyglot.js

Maak één bestand dat als meerdere formaten geopend kan worden.
- Standaard: MP4 + PDF (optioneel extra HTML-payload)
- HTML-first: HTML + PDF (geen video), direct bruikbaar als .html of .pdf

## Vereisten
- Node.js 16+

## Gebruik (Windows PowerShell)
- MP4 + PDF (uitvoer: polyglot.dat)
  ```powershell
  node .\Polyglot.js '.\files\KEUZE TOPIC.pdf' '.\files\patipapapati.mp4'
  ```
- MP4 + PDF + HTML-payload
  ```powershell
  node .\Polyglot.js '.\files\KEUZE TOPIC.pdf' '.\files\patipapapati.mp4' '.\files\HelloWorld.html' 'polyglot.dat'
  ```
- HTML-first (HTML + PDF, geen video)
  ```powershell
  node .\Polyglot.js '.\files\KEUZE TOPIC.pdf' '.\files\patipapapati.mp4' '.\files\HelloWorld.html' 'polyglot.html' --html-first
  ```

## Openen
- Standaard modus: hernoem uitvoer naar .mp4 (video) of .pdf (document)
- HTML-first modus: hernoem naar .html of .pdf

## Compatibiliteit en tips
- PDF: kan rechtstreeks in Visual Studio Code geopend worden (ingebouwde PDF viewer).
- HTML (standaard modus): HTML-payload staat aan het einde; in Chromium/Edge werkt dit deels, in Firefox niet. Scroll helemaal naar beneden om de HTML-sectie te kunnen zien.
- HTML-first modus: HTML opent direct normaal in de browser (geen video in deze modus).
- MP4: werkt vrijwel overal in gangbare videospelers en browsers.

## Testbestanden
In de map `files` staan 3 voorbeeldbestanden om te testen:
- `KEUZE TOPIC.pdf`
- `patipapapati.mp4`
- `HelloWorld.html`

## Bronnen
Gecodeerd met GitHub Copilot (AI-assistent).
