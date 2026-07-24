import { Injectable } from '@angular/core';
import { ComponentBoundingBox, ProjectSheetInfo } from '../models/estimator.types';

export interface SheetRegion {
  id: string;
  image: string;
  sheet: ProjectSheetInfo;
  crop: ComponentBoundingBox;
  renderScale: number;
  extractedText: string;
}

export interface MechanicalPdfResult { images: string[]; sheets: ProjectSheetInfo[]; regions: SheetRegion[]; }

@Injectable({ providedIn: 'root' })
export class MechanicalPdfService {
  private readonly renderScale = 1.5;
  private readonly interestPattern = /HVAC|DUCT|VAV|VSV|FCU|AHU|RTU|EF|EXHAUST|SUPPLY|RETURN|TRANSFER|DIFFUSER|GRILLE|FLEX|PIPE|PIPING|CHW|CONDENSATE|REFRIG|TRANSITION|REDUCER|ELBOW|TDF|S&D|GA|GALV|STEEL|ALUMIN|NOTE|INSTALL|REMOVE|RELOCATE|CFM|\d+\s*[x×]\s*\d+|\d+['"]/i;

  async render(file: File, maxSheets: number): Promise<MechanicalPdfResult> {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString();
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const detected = await this.detectMechanicalSheets(pdf);
    const sheets = (detected.length ? detected : [await this.fallbackSheet(pdf)]).slice(0, Math.max(1, maxSheets));
    const images: string[] = [];
    const regions: SheetRegion[] = [];
    for (const sheet of sheets) {
      const rendered = await this.renderSheet(pdf, sheet);
      images.push(rendered.image);
      regions.push(...rendered.regions);
    }
    return { images, sheets, regions };
  }

  relevantText(text: string): string {
    const lines = text.split('\n');
    const selected = new Set<number>();
    lines.forEach((line, index) => {
      if (this.interestPattern.test(line)) for (let nearby = Math.max(0, index - 1); nearby <= Math.min(lines.length - 1, index + 1); nearby++) selected.add(nearby);
    });
    return ([...selected].sort((a, b) => a - b).map(index => lines[index]).join('\n') || text).slice(0, 8000);
  }

  private async detectMechanicalSheets(pdf: any): Promise<ProjectSheetInfo[]> {
    const sheets: ProjectSheetInfo[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent().catch(() => ({ items: [] as any[] }));
      const text = content.items.map((item: any) => item.str).join(' ');
      const sheetNumber = this.sheetNumber(text);
      if (sheetNumber && this.interestPattern.test(text)) {
        sheets.push({ page: pageNumber, sheet_number: sheetNumber, discipline: 'Mechanical', extracted_text: this.positionedText(content.items) });
      }
    }
    return sheets;
  }

  private async fallbackSheet(pdf: any): Promise<ProjectSheetInfo> {
    const page = await pdf.getPage(1);
    const content = await page.getTextContent().catch(() => ({ items: [] as any[] }));
    return { page: 1, sheet_number: 'PAGE-1', discipline: 'Unknown', extracted_text: this.positionedText(content.items) };
  }

  private positionedText(items: any[]): string {
    return items.filter(item => String(item.str ?? '').trim())
      .map(item => ({ text: String(item.str).trim(), x: Number(item.transform?.[4] ?? 0), y: Number(item.transform?.[5] ?? 0) }))
      .sort((a, b) => Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x - b.x)
      .map(item => `[x=${item.x.toFixed(1)},y=${item.y.toFixed(1)}] ${item.text}`).join('\n');
  }

  private sheetNumber(text: string): string | undefined {
    const matches = [...text.replace(/\s+/g, ' ').matchAll(/\bM(?:\d{3}[A-Z]?|\d{1,2}\.\d{1,2}[A-Z]?)\b/gi)].map(match => match[0].toUpperCase());
    return matches.at(-1);
  }

  private async renderSheet(pdf: any, sheet: ProjectSheetInfo): Promise<{ image: string; regions: SheetRegion[] }> {
    const page = await pdf.getPage(sheet.page);
    const content = await page.getTextContent().catch(() => ({ items: [] as any[] }));
    const sourceViewport = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: this.renderScale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo crear el lienzo del plano.');
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const crops = this.gridCrops();
    const regions = crops.map((crop, index) => ({
      id: `${sheet.sheet_number}-R${index + 1}`,
      image: this.cropCanvas(canvas, crop),
      sheet,
      crop: { ...crop, page: sheet.page, sheet_number: sheet.sheet_number },
      renderScale: this.renderScale,
      extractedText: this.positionedText(this.itemsInCrop(content.items, crop, sourceViewport.width, sourceViewport.height)),
    }));
    return { image: this.encodeForAi(canvas, 2048), regions };
  }

  private gridCrops(): ComponentBoundingBox[] {
    return Array.from({ length: 9 }, (_, index) => {
      const row = Math.floor(index / 3);
      const column = index % 3;
      return { x: column / 3, y: row / 3, width: 1 / 3, height: 1 / 3 };
    });
  }

  private cropCanvas(source: HTMLCanvasElement, crop: ComponentBoundingBox): string {
    const sx = Math.round(crop.x * source.width);
    const sy = Math.round(crop.y * source.height);
    const width = Math.min(source.width - sx, Math.round(crop.width * source.width));
    const height = Math.min(source.height - sy, Math.round(crop.height * source.height));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d')?.drawImage(source, sx, sy, width, height, 0, 0, width, height);
    return this.encodeForAi(canvas, 1200);
  }

  private encodeForAi(source: HTMLCanvasElement, maxSide: number): string {
    const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
    if (scale === 1) return source.toDataURL('image/jpeg', 0.62);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.62);
  }

  private itemsInCrop(items: any[], crop: ComponentBoundingBox, pageWidth: number, pageHeight: number): any[] {
    return items.filter(item => {
      const x = Number(item.transform?.[4] ?? 0) / pageWidth;
      const y = 1 - Number(item.transform?.[5] ?? 0) / pageHeight;
      return x >= crop.x && x < crop.x + crop.width && y >= crop.y && y < crop.y + crop.height;
    });
  }
}
