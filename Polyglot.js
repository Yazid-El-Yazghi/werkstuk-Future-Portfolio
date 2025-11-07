const fs = require('fs');
const path = require('path');

/**
 * Polyglot Bestand Maker
 * Maakt een enkel bestand dat kan worden geopend als PDF, MP4, of PNG afhankelijk van de extensie
 * 
 * De techniek gebruikt:
 * - PDF: Commentaar aan het begin wordt genegeerd, dus we kunnen andere formaten voorvoegen
 * - MP4: Atoms/boxes structuur staat aangepaste data toe
 * - PNG: Heeft een specifieke handtekening en chunk structuur
 */

class PolyglotCreator {
    constructor() {
        this.pdfData = null;
        this.mp4Data = null;
        this.htmlData = null;
        this.htmlFirst = false; // modus vlag voor HTML+PDF polyglot
    }

    /**
     * Zoek de index van een sub-array in een array
     * Helper functie voor PDF offset correcties
     */
    findSubArrayIndex(array, subArray, startIndex = 0) {
        for (let i = startIndex; i <= array.length - subArray.length; i++) {
            let match = true;
            for (let j = 0; j < subArray.length; j++) {
                if (array[i + j] !== subArray[j]) {
                    match = false;
                    break;
                }
            }
            if (match) return i;
        }
        return -1;
    }

    /**
     * Pad een string links met een specifiek karakter
     * Helper functie voor PDF offset formatting
     */
    padLeft(str, targetLen, padChar = "0") {
        str = str.toString();
        return padChar.repeat(Math.max(0, targetLen - str.length)) + str;
    }

    /**
     * Corrigeer PDF offsets na samenvoeging met andere bestanden
     * Gebaseerd op beheader.js implementatie
     */
    fixPdfOffsets(pdfBuffer, baseOffset) {
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();

        try {
            // Zoek cross-reference table (xref)
            const xrefStart = this.findSubArrayIndex(pdfBuffer, encoder.encode("\nxref")) + 1;
            if (xrefStart <= 0) {
                console.log('  ⚠ Waarschuwing: xref tabel niet gevonden, PDF offsets niet gecorrigeerd');
                return pdfBuffer;
            }

            const offsetStart = this.findSubArrayIndex(pdfBuffer, encoder.encode("\n0000000000"), xrefStart) + 1;
            const startxrefStart = this.findSubArrayIndex(pdfBuffer, encoder.encode("\nstartxref"), xrefStart) + 1;
            const startxrefEnd = pdfBuffer.indexOf(0x0A, startxrefStart + 11);

            if (offsetStart <= 0 || startxrefStart <= 0 || startxrefEnd <= 0) {
                console.log('  ⚠ Waarschuwing: PDF offset markers niet gevonden');
                return pdfBuffer;
            }

            // Lees xref header (name, index, count)
            const xrefHeader = decoder.decode(pdfBuffer.slice(xrefStart, offsetStart));
            const count = parseInt(xrefHeader.trim().replace(/\s+/g, ' ').split(' ').pop(), 10);

            if (isNaN(count) || count <= 0) {
                console.log('  ⚠ Waarschuwing: Ongeldig aantal xref entries');
                return pdfBuffer;
            }

            console.log(`  → ${count} PDF offset entries corrigeren...`);

            // Corrigeer alle offset entries
            let curr = offsetStart;
            for (let i = 0; i < count; i++) {
                const offset = parseInt(decoder.decode(pdfBuffer.slice(curr, curr + 10)).trim(), 10);
                if (!isNaN(offset) && offset > 0) {
                    const newOffset = offset + baseOffset;
                    const offsetStr = this.padLeft(newOffset, 10).slice(0, 10);
                    Buffer.from(encoder.encode(offsetStr)).copy(pdfBuffer, curr);
                }
                curr = pdfBuffer.indexOf(0x0A, curr + 1) + 1;
                if (curr <= 0) break;
            }

            // Corrigeer startxref offset
            const startxref = parseInt(decoder.decode(pdfBuffer.slice(startxrefStart + 10, startxrefEnd)).trim(), 10);
            if (!isNaN(startxref) && startxref > 0) {
                const newStartxref = (startxref + baseOffset).toString();
                Buffer.from(encoder.encode(newStartxref)).copy(pdfBuffer, startxrefStart + 10);
                
                // Herstel %%EOF indien overschreven
                const eofPos = startxrefStart + 10 + newStartxref.length;
                Buffer.from(encoder.encode("\n%%EOF\n")).copy(pdfBuffer, eofPos);
                
                // Vul rest met nullen
                for (let i = eofPos + 7; i < pdfBuffer.length && i < eofPos + 20; i++) {
                    pdfBuffer[i] = 0;
                }
            }

            console.log('  ✓ PDF offsets gecorrigeerd');
            return pdfBuffer;

        } catch (e) {
            console.log('  ⚠ Waarschuwing: PDF offset correctie gefaald:', e.message);
            return pdfBuffer;
        }
    }

    /**
     * Laad bronbestanden
     */
    loadFiles(pdfPath, mp4Path, htmlPath) {
        console.log('Bestanden laden...');
        
        if (pdfPath && fs.existsSync(pdfPath)) {
            this.pdfData = fs.readFileSync(pdfPath);
            console.log(`✓ PDF geladen: ${pdfPath} (${this.pdfData.length} bytes)`);
        }
        
        if (mp4Path && fs.existsSync(mp4Path)) {
            this.mp4Data = fs.readFileSync(mp4Path);
            console.log(`✓ MP4 geladen: ${mp4Path} (${this.mp4Data.length} bytes)`);
        }
        
        if (htmlPath && fs.existsSync(htmlPath)) {
            this.htmlData = fs.readFileSync(htmlPath);
            console.log(`✓ HTML geladen: ${htmlPath} (${this.htmlData.length} bytes)`);
        }
    }

    /**
     * Maak een polyglot bestand dat PDF en MP4 combineert
     * Dit is de meest voorkomende en betrouwbare combinatie
     */
    createPdfMp4Polyglot(outputPath) {
        console.log('\nPDF/MP4 polyglot maken...');
        
        if (!this.pdfData || !this.mp4Data) {
            throw new Error('Beide PDF en MP4 bestanden moeten geladen zijn');
        }

        // Strategie: Voeg PDF toe aan MP4 met juiste offset afhandeling
        // MP4 lezers zullen de PDF data aan het einde negeren
        // PDF lezers zullen naar de PDF inhoud springen met startxref
        
        const buffers = [];
        
        // 1. Begin met MP4 data
        buffers.push(this.mp4Data);
        
        // 2. Voeg padding toe om uit te lijnen (optioneel maar handig)
        const padding = Buffer.alloc(16, 0);
        buffers.push(padding);
        
        // 3. Bereken offset waar PDF begint
        const pdfOffset = this.mp4Data.length + padding.length;
        
        // 4. Voeg PDF data toe
        // Pas PDF aan om zelfstandig te zijn op deze offset
        let modifiedPdf = this.adjustPdfOffsets(this.pdfData, pdfOffset);
        buffers.push(modifiedPdf);
        
        // 5. Combineer alle buffers
        const polyglot = Buffer.concat(buffers);
        
        // 6. Schrijf naar bestand
        fs.writeFileSync(outputPath, polyglot);
        console.log(`✓ Polyglot gemaakt: ${outputPath} (${polyglot.length} bytes)`);
        console.log(`  - Hernoem naar .mp4 om video af te spelen`);
        console.log(`  - Hernoem naar .pdf om PDF te lezen`);
        
        return outputPath;
    }

    /**
     * Pas PDF interne offsets aan indien nodig
     * Dit is een vereenvoudigde versie - volledige implementatie zou PDF structuur parsen
     */
    adjustPdfOffsets(pdfData, offset) {
        // Voor de meeste PDFs kunnen we ze simpelweg voorvoegen met de MP4
        // PDF lezers zijn ontworpen om de startxref vanaf het einde van het bestand te vinden
        
        // Maak een buffer met PDF header op de juiste positie
        const result = Buffer.from(pdfData);
        
        // PDFs worden vanaf het einde gelezen, dus dit werkt vaak zonder aanpassing
        return result;
    }

    /**
     * Alternatieve methode: Maak PDF met ingesloten MP4
     * De PDF bevat de MP4 als bijlage/stream
     */
    createPdfWithEmbeddedMp4(outputPath) {
        console.log('\nPDF met ingesloten MP4 maken...');
        
        if (!this.pdfData || !this.mp4Data) {
            throw new Error('Beide PDF en MP4 bestanden moeten geladen zijn');
        }

        // Voeg simpelweg MP4 toe na PDF
        // Meeste PDF lezers zullen nakomende data negeren
        const buffers = [this.pdfData, this.mp4Data];
        const combined = Buffer.concat(buffers);
        
        fs.writeFileSync(outputPath, combined);
        console.log(`✓ Bestand gemaakt: ${outputPath}`);
        
        return outputPath;
    }

    /**
     * Eenvoudige samenvoegingsmethode (werkt voor PDF toegevoegd aan MP4)
     * Met PDF offset correctie; ondersteunt optionele HTML toevoeging
     */
    createSimplePolyglot(outputPath) {
        console.log('\nPolyglot maken (MP4 + PDF + optioneel HTML)...');
        
        const buffers = [];
        let currentOffset = 0;
        
        // MP4 eerst (videospelers lezen vanaf het begin)
        if (this.mp4Data) {
            buffers.push(this.mp4Data);
            currentOffset += this.mp4Data.length;
            console.log(`  → MP4 toegevoegd op offset 0 (${this.mp4Data.length} bytes)`);
        }
        
        // PDF tweede (PDF lezers scannen vanaf het einde)
        if (this.pdfData) {
            // Maak een kopie van PDF data voor modificatie
            const pdfCopy = Buffer.from(this.pdfData);
            
            // Voeg PDF header toe met wrapping voor MP4 data
            // Dit maakt de PDF aware van de voorafgaande MP4 data
            const pdfHeaderWrap = Buffer.from('\n%PDF-wrapper\n');
            
            // Corrigeer PDF offsets op basis van huidige positie
            const correctedPdf = this.fixPdfOffsets(pdfCopy, currentOffset);
            
            buffers.push(correctedPdf);
            console.log(`  → PDF toegevoegd op offset ${currentOffset} (${correctedPdf.length} bytes)`);
            currentOffset += correctedPdf.length;
        }
        
        // HTML derde (optioneel, wordt gewoon toegevoegd als data)
        if (this.htmlData) {
            // Kleine marker plaatsen voordat HTML begint, om later terug te vinden
            const marker = Buffer.from('\n<!-- __POLYGLOT_HTML_START__ -->\n');
            buffers.push(marker);
            currentOffset += marker.length;
            buffers.push(this.htmlData);
            console.log(`  → HTML toegevoegd op offset ${currentOffset} (${this.htmlData.length} bytes)`);
            currentOffset += this.htmlData.length;
        }
        
        const polyglot = Buffer.concat(buffers);
        fs.writeFileSync(outputPath, polyglot);
        
        console.log(`\n✓ Polyglot gemaakt: ${outputPath} (${polyglot.length} bytes totaal)`);
        
        return outputPath;
    }

    /**
     * HTML-first PDF polyglot.
     * Bestand begint als geldig HTML-document zodat browser direct rent.
     * Binnen de eerste 1024 bytes plaatsen we ook een '%PDF-' header zodat
     * PDF readers de file toch herkennen. MP4 wordt in deze modus NIET ondersteund.
     */
    createHtmlPdfPolyglot(outputPath) {
        if (!this.pdfData || !this.htmlData) {
            throw new Error('HTML-first modus vereist zowel HTML als PDF');
        }
        console.log('\nHTML+PDF polyglot maken (HTML eerst)...');

        // Extracteer eventuele PDF header om duplicatie te voorkomen.
        let pdfBuffer = Buffer.from(this.pdfData);
        const pdfHeaderIndex = pdfBuffer.indexOf('%PDF-');
        if (pdfHeaderIndex > 0) {
            // Snij alles vóór %PDF- weg (soms garbage / BOM)
            pdfBuffer = pdfBuffer.slice(pdfHeaderIndex);
        }
        if (!pdfBuffer.slice(0,5).toString().startsWith('%PDF-')) {
            throw new Error('PDF header niet gevonden (%PDF-).');
        }

        // Bouw HTML header; injecteer PDF header binnen comment zodat browser het negeert.
        const htmlHeaderParts = [];
        htmlHeaderParts.push('<!DOCTYPE html>\n');
        htmlHeaderParts.push('<html lang="nl">\n<head>\n<meta charset="UTF-8" />\n<title>Polyglot HTML/PDF</title>');
        htmlHeaderParts.push('\n<style>body{font-family:system-ui;background:#0f172a;color:#e5e7eb;margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh}main{max-width:720px;padding:32px;background:#111827;border:1px solid #1f2937;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.35)}h1{margin:0 0 12px;font-size:clamp(1.6rem,2.4vw+1rem,2.6rem)}p{margin:0 0 8px;opacity:.85}</style>');
        // PDF header injectie binnen comment
        const pdfHeaderLine = pdfBuffer.slice(0, pdfBuffer.indexOf('\n') + 1).toString();
        htmlHeaderParts.push(`\n<!-- __PDF_HEADER_START__ ${pdfHeaderLine.replace(/</g,'&lt;').trim()} __PDF_HEADER_END__ -->`);
        htmlHeaderParts.push('\n</head>\n<body>\n<main>\n<h1>HTML + PDF Polyglot</h1>');
        htmlHeaderParts.push('<p>Dit bestand is zowel een HTML pagina als een PDF document.</p>');
        htmlHeaderParts.push('<p>Open in de browser voor HTML. Hernoem naar .pdf voor het document.</p>');
        htmlHeaderParts.push('</main>');
        htmlHeaderParts.push('\n</body>\n</html>\n');

        const htmlHeader = Buffer.from(htmlHeaderParts.join(''));

        // Controle: PDF header moet binnen eerste 1024 bytes liggen
        if (htmlHeader.indexOf('%PDF-') === -1) {
            // Voeg echte PDF header opnieuw (onbewerkt) binnen bereik 1024
            const pdfHeaderComment = Buffer.from(`\n<!--%PDF-INJECT:${pdfHeaderLine.trim()}-->\n`);
            const tentative = Buffer.concat([htmlHeader, pdfHeaderComment]);
            if (tentative.length <= 1024) {
                console.log('  → PDF header geïnjecteerd binnen eerste 1024 bytes.');
                htmlHeaderParts.push(`<!--%PDF-INJECT:${pdfHeaderLine.trim()}-->\n`);
            } else {
                console.log('  ⚠ Waarschuwing: HTML header te groot; PDF readers kunnen dit mogelijk niet herkennen.');
            }
        }

        const finalHtmlHeader = Buffer.from(htmlHeaderParts.join(''));

        // Combineer: HTML eerst, daarna volledige PDF (inclusief header al aanwezig)
        const polyglot = Buffer.concat([finalHtmlHeader, pdfBuffer]);
        fs.writeFileSync(outputPath, polyglot);
        console.log(`✓ HTML-first polyglot gemaakt: ${outputPath} (${polyglot.length} bytes)`);
        console.log('  - Hernoem naar .html voor pagina');
        console.log('  - Hernoem naar .pdf voor document');
        return outputPath;
    }
}

/**
 * Hoofduitvoeringsfunctie
 */
function main() {
    const args = process.argv.slice(2);
    
    if (args.length < 2) {
        console.log('Polyglot Bestand Maker');
        console.log('======================\n');
        console.log('Gebruik: node Polyglot.js <pdf_bestand> <mp4_bestand> [html_bestand] [uitvoer_bestand] [--html-first]');
        console.log('\nVoorbeelden:');
        console.log('  node Polyglot.js document.pdf video.mp4');
        console.log('  node Polyglot.js document.pdf video.mp4 pagina.html');
        console.log('  node Polyglot.js document.pdf video.mp4 pagina.html uitvoer.dat');
        console.log('  node Polyglot.js document.pdf dummy.mp4 pagina.html polyglot.html --html-first');
        console.log('\nHet uitvoerbestand kan hernoemd worden naar .pdf of .mp4 om als verschillende formaten te openen.');
        console.log('HTML wordt als extra data toegevoegd en is niet direct als .html te openen (header-conflict).');
        console.log('--html-first: genereer variant met HTML aan het begin (geen video); wel bruikbaar als .html en .pdf.');
        console.log('Als uitvoer_bestand niet is opgegeven, wordt "polyglot.dat" gebruikt.');
        process.exit(1);
    }

    const pdfPath = args[0];
    const mp4Path = args[1];
    let htmlPath = null;
    let outputPath = 'polyglot.dat';

    // Bepaal of 3e argument HTML of uitvoerbestand is
    let htmlFirstFlag = false;

    if (args.length >= 3) {
        const thirdArg = args[2];
        // Controleer of het een bestaand HTML bestand is
        if (fs.existsSync(thirdArg) && /\.(html|htm|xhtml)$/i.test(thirdArg)) {
            htmlPath = thirdArg;
            if (args.length >= 4) {
                outputPath = args[3];
                // Extra flags kunnen daarna staan
                if (args.length >= 5) {
                    htmlFirstFlag = args.includes('--html-first') || args.includes('-H');
                }
            }
        } else {
            // Behandel als uitvoerbestandsnaam
            outputPath = thirdArg;
            // Mogelijke flags verderop
            if (args.length >= 4) {
                htmlFirstFlag = args.slice(3).some(a => a === '--html-first' || a === '-H');
            }
            // HTML bestand kan dan later nog via flag niet meegegeven worden (alleen polyglot zonder HTML)
        }
    }
    // Indien flags maar nog niet gedetecteerd (bij weinig args)
    if (!htmlFirstFlag) {
        htmlFirstFlag = args.includes('--html-first') || args.includes('-H');
    }

    // Valideer invoerbestanden (controleer alleen bestanden die zouden moeten bestaan)
    const missingFiles = [];
    if (!fs.existsSync(pdfPath)) missingFiles.push(pdfPath);
    if (!fs.existsSync(mp4Path)) missingFiles.push(mp4Path);
    if (htmlPath && !fs.existsSync(htmlPath)) missingFiles.push(htmlPath);

    if (missingFiles.length > 0) {
        console.error('Fout: De volgende INVOER bestanden bestaan niet:');
        missingFiles.forEach(file => console.error(`  - ${file}`));
        process.exit(1);
    }

    try {
        // Maak polyglot
    const creator = new PolyglotCreator();
    creator.loadFiles(pdfPath, mp4Path, htmlPath);
    creator.htmlFirst = htmlFirstFlag;
        
        // Gebruik de eenvoudige methode die het beste werkt voor PDF/MP4
        if (htmlFirstFlag) {
            if (!htmlPath) {
                console.log('⚠ --html-first vereist een HTML bestand. Vlag genegeerd.');
                creator.createSimplePolyglot(outputPath);
            } else {
                // In HTML-first modus negeren we MP4 (video onbruikbaar) voor compatibiliteit
                creator.mp4Data = null; // expliciet uitschakelen
                creator.createHtmlPdfPolyglot(outputPath);
            }
        } else {
            creator.createSimplePolyglot(outputPath);
        }
        
        console.log('\n=== Gelukt! ===');
        console.log(`\nPolyglot bestand gemaakt: ${outputPath}`);
        console.log('\nHoe te gebruiken:');
        if (!htmlFirstFlag) {
            console.log(`  1. Kopieer ${outputPath} naar test.mp4 → Open om video te bekijken`);
            console.log(`  2. Kopieer ${outputPath} naar test.pdf → Open om PDF te lezen`);
            if (htmlPath) {
                console.log(`  3. HTML payload aanwezig (zoek marker <!-- __POLYGLOT_HTML_START__ -->)`);
            }
        } else {
            console.log(`  1. Hernoem ${outputPath} naar pagina.html → Open in browser`);
            console.log(`  2. Hernoem ${outputPath} naar document.pdf → Open als PDF`);
            console.log('  (Video niet beschikbaar in HTML-first modus)');
        }
        console.log('\nOpmerking: Dit werkt omdat:');
        console.log('  - Videospelers lezen vanaf het begin van het bestand');
        console.log('  - PDF lezers scannen vanaf het einde om de PDF structuur te vinden');
        if (htmlFirstFlag) {
            console.log('  - HTML staat vooraan (geldige DOCTYPE); PDF header is binnen eerste 1024 bytes');
        } else if (htmlPath) {
            console.log('  - HTML is als extra payload toegevoegd (geen geldig .html aan het begin)');
        }
        console.log('  - In standaard modus: MP4 vooraan, PDF achteraan');
        
    } catch (error) {
        console.error('\nFout:', error.message);
        process.exit(1);
    }
}

// Uitvoeren als direct aangeroepen
if (require.main === module) {
    main();
}

// Exporteren voor gebruik als module
module.exports = PolyglotCreator;
