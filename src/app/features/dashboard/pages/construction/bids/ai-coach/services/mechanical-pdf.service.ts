import { Injectable } from '@angular/core';
import { ProjectSheetInfo } from '../models/estimator.types';

export interface MechanicalPdfResult {
  images: string[];
  sheets: ProjectSheetInfo[];
}

export interface SheetBatch {
  images: string[];
  sheets: ProjectSheetInfo[];
}

@Injectable({ providedIn: 'root' })
export class MechanicalPdfService {
  async render(file: File, maxSheets: number): Promise<MechanicalPdfResult> {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const detected = await this.detectMechanicalSheets(pdf);
    const sheets = (detected.length ? detected : [await this.fallbackSheet(pdf)]).slice(0, Math.max(1, maxSheets));
    const images: string[] = [];
    for (const sheet of sheets) {
      images.push(await this.renderPage(pdf, sheet.page));
    }
    return { images, sheets };
  }

  batches(images: string[], sheets: ProjectSheetInfo[], size = 1): SheetBatch[] {
    const result: SheetBatch[] = [];
    for (let index = 0; index < images.length; index += size) {
      result.push({
        images: images.slice(index, index + size),
        sheets: sheets.slice(index, index + size),
      });
    }
    return result;
  }

  relevantText(text: string): string {
    const keywords = /HVAC|DUCT|VAV|VSV|FCU|AHU|RTU|EF|EXHAUST|SUPPLY|RETURN|TRANSFER|DIFFUSER|GRILLE|FLEX|PIPE|PIPING|CHW|CONDENSATE|REFRIG|TRANSITION|REDUCER|ELBOW|TDF|S&D|GA|GALV|STEEL|ALUMIN|NOTE|INSTALL|REMOVE|RELOCATE|CFM|\d+\s*[x×]\s*\d+|\d+['"]/i;
    const lines = text.split('\n');
    const selected = new Set<number>();
    lines.forEach((line, index) => {
      if (keywords.test(line)) {
        for (let nearby = Math.max(0, index - 1); nearby <= Math.min(lines.length - 1, index + 1); nearby++) {
          selected.add(nearby);
        }
      }
    });

    const extracted = [...selected]
      .sort((a, b) => a - b)
      .map((index) => lines[index])
      .join('\n');

    return (extracted || text).slice(0, 12000);
  }

  private async detectMechanicalSheets(pdf: any): Promise<ProjectSheetInfo[]> {
    const sheets: ProjectSheetInfo[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent().catch(() => ({ items: [] as any[] }));
      const sheetNumber = this.sheetNumber(content.items.map((item: any) => item.str).join(' '));
      if (sheetNumber) {
        sheets.push({
          page: pageNumber,
          sheet_number: sheetNumber,
          discipline: 'Mechanical',
          extracted_text: this.positionedText(content.items),
        });
      }
    }
    return sheets;
  }

  private async fallbackSheet(pdf: any): Promise<ProjectSheetInfo> {
    const page = await pdf.getPage(1);
    const content = await page.getTextContent().catch(() => ({ items: [] as any[] }));
    return {
      page: 1,
      sheet_number: 'PAGE-1',
      discipline: 'Unknown',
      extracted_text: this.positionedText(content.items),
    };
  }

  private positionedText(items: any[]): string {
    return items
      .filter((item) => String(item.str ?? '').trim())
      .map((item) => ({
        text: String(item.str).trim(),
        x: Number(item.transform?.[4] ?? 0),
        y: Number(item.transform?.[5] ?? 0),
      }))
      .sort((a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x - b.x))
      .map((item) => `[x=${item.x.toFixed(1)},y=${item.y.toFixed(1)}] ${item.text}`)
      .join('\n');
  }

  private sheetNumber(text: string): string | undefined {
    const matches = [...text.replace(/\s+/g, ' ').matchAll(/\bM(?:\d{3}[A-Z]?|\d{1,2}\.\d{1,2}[A-Z]?)\b/gi)]
      .map((match) => match[0].toUpperCase());
    return matches.at(-1);
  }

  private async renderPage(pdf: any, pageNumber: number): Promise<string> {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('No se pudo crear el lienzo del plano.');
    }
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.72);
  }
}
