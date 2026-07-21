import { Injectable } from '@angular/core';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { AiComponentItem, AiEstimate, ComponentBoundingBox, EstimateResult, ProjectSheetInfo } from '../models/estimator.types';

@Injectable({ providedIn: 'root' })
export class EstimateExportService {
  excel(result: EstimateResult, readings: AiEstimate[], components: AiComponentItem[], sheets: ProjectSheetInfo[], filename: string): void {
    const budget = result.divisions.flatMap((division) =>
      division.lines.map((line) => ({
        División: division.name,
        Concepto: line.description,
        Cantidad: line.quantity,
        'Costo unitario': line.unitCost,
        Total: line.total,
      }))
    );

    budget.push({
      División: 'TOTAL',
      Concepto: 'Total proyecto',
      Cantidad: 1,
      'Costo unitario': result.totals.grandTotal,
      Total: result.totals.grandTotal,
    });

    const componentRows = components.map((item) => ({
      Tipo: item.type,
      Tag: item.tag ?? '',
      Etiqueta: item.label ?? '',
      Descripción: item.description ?? '',
      Material: item.material ?? '',
      Dimensiones: this.dimensions(item),
      Espesor: item.thickness ?? '',
      CodigoMaterial: item.material_code ?? '',
      ConexionEntrada: item.connection_in ?? '',
      ConexionSalida: item.connection_out ?? '',
      SistemaVAV: item.system ?? '',
      AnotacionOriginal: item.raw_annotation ?? '',
      MetodoMedicion: item.measurement_method ?? '',
      Procedencia: this.source(item),
      Cantidad: item.quantity,
      Unidad: item.unit ?? 'ea',
      PesoKg: item.weight_kg ?? '',
      Confidence: this.percent(item.confidence),
      ReferenciaPlano: item.plan_reference ?? '',
      Notas: item.notes ?? '',
    }));

    const workbook = XLSX.utils.book_new();
    this.sheet(workbook, budget, 'Presupuesto');
    this.sheet(workbook, this.takeoffRows(result.takeoff), 'Takeoff validado');
    this.sheet(workbook, sheets.map((sheet) => ({
      Pagina: sheet.page,
      Hoja: sheet.sheet_number,
      Titulo: sheet.title ?? '',
      Disciplina: sheet.discipline ?? '',
    })), 'Hojas M');
    this.sheet(workbook, componentRows, 'Componentes');
    this.sheet(workbook, componentRows.filter((row) => row.Procedencia === 'Extraído'), 'Inventario confirmado');
    this.sheet(workbook, componentRows.filter((row) => row.Procedencia !== 'Extraído'), 'Inventario calculado');
    this.sheet(workbook, readings.map((r, index) => ({
      Lectura: index + 1,
      Tons: r.tonnage_total ?? 0,
      VAV: r.equipment?.['vav_units'] ?? 0,
      FCU: r.equipment?.['fcu_units'] ?? 0,
      Supply: r.air_distribution?.['supply_diffusers'] ?? 0,
      Días: r.installation_days_estimate ?? 0,
      Demo: r.demo_hours_estimate ?? 0,
      Raw: JSON.stringify(r),
    })), 'Lecturas IA');

    XLSX.writeFile(workbook, `${filename}_estimacion.xlsx`);
  }

  text(components: AiComponentItem[], filename: string): void {
    const headers = [
      'Tipo de componente',
      'Dimensiones (ancho x alto x largo)',
      'Espesor',
      'Material',
      'Conexión entrada/salida',
      'Sistema o VAV',
      'Cantidad',
      'Unidad',
      'Calculado/Extraído',
      'Anotación original',
      'Método de medición',
      'Hoja/referencia',
      'Notas',
    ];

    const row = (item: AiComponentItem) => [
      item.type,
      this.dimensions(item),
      item.thickness,
      item.material_code || item.material,
      [item.connection_in, item.connection_out].filter(Boolean).join('/'),
      item.system,
      item.quantity,
      item.unit || 'ea',
      this.source(item),
      item.raw_annotation,
      item.measurement_method,
      item.plan_reference,
      item.notes,
    ].map(this.clean).join('\t');

    const confirmed = components.filter((item) => this.source(item) === 'Extraído');
    const calculated = components.filter((item) => this.source(item) !== 'Extraído');

    this.downloadText([
      'INVENTARIO CONFIRMADO - TRANSCRIPCIÓN VERIFICADA',
      headers.join('\t'),
      ...confirmed.map(row),
      '',
      'INVENTARIO CALCULADO - REQUIERE VALIDACIÓN HUMANA',
      headers.join('\t'),
      ...calculated.map(row),
    ].join('\r\n'), `${filename}_componentes.txt`);
  }

  budgetPdf(result: EstimateResult, filename: string): void {
    const doc = new jsPDF();
    let y = 18;
    doc.setFontSize(18);
    doc.text('Estimación HVAC - iBider', 14, y);
    y += 10;
    doc.setFontSize(11);
    doc.text(`${result.project.projectName} · ${result.project.location}`, 14, y);
    y += 10;

    result.divisions.forEach((division) => {
      doc.setFont('helvetica', 'bold');
      doc.text(`${division.name}: ${this.currency(division.total)}`, 14, y);
      y += 6;
    });

    y += 5;
    doc.setFontSize(16);
    doc.text(`Total: ${this.currency(result.totals.grandTotal)}`, 14, y);
    doc.addPage();
    y = 18;
    doc.setFontSize(16);
    doc.text('Componentes y partes', 14, y);
    doc.setFontSize(9);
    y += 9;

    result.components.forEach((item, index) => {
      const lines = doc.splitTextToSize(`${index + 1}. ${item.tag || item.label || item.type} | ${item.quantity} ${item.unit || 'ea'} | ${this.dimensions(item)}`, 182);
      lines.forEach((line: string) => {
        if (y > 282) {
          doc.addPage();
          y = 18;
        }
        doc.text(line, 14, y);
        y += 5;
      });
    });

    doc.save(`${filename}_estimacion.pdf`);
  }

  reviewPdf(images: string[], sheets: ProjectSheetInfo[], components: AiComponentItem[], filename: string): void {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
    images.forEach((image, index) => {
      if (index) {
        doc.addPage('letter', 'landscape');
      }

      const sheet = sheets[index];
      const width = doc.internal.pageSize.getWidth();
      const height = doc.internal.pageSize.getHeight();
      const box = { x: 8, y: 18, width: width - 16, height: height - 28 };
      doc.setFontSize(13);
      doc.text(`iBider QA - Hoja ${sheet?.sheet_number ?? index + 1}`, 8, 10);
      doc.addImage(image, 'JPEG', box.x, box.y, box.width, box.height);

      components.forEach((item, itemIndex) => {
        this.boxes(item, sheet, sheets.length).forEach((area) => {
          const x = box.x + this.clamp(area.x) * box.width;
          const y = box.y + this.clamp(area.y) * box.height;
          const w = Math.max(4, this.clamp(area.width) * box.width);
          const h = Math.max(4, this.clamp(area.height) * box.height);
          doc.setDrawColor(255, 152, 0);
          doc.rect(x, y, w, h);
          doc.setFontSize(7);
          doc.text(item.tag || item.label || `${item.type}-${itemIndex + 1}`, x + 1, Math.max(box.y + 4, y - 1));
        });
      });
    });

    doc.save(`${filename}_revision_hojas_analizadas.pdf`);
  }

  dimensions(item: AiComponentItem): string {
    const values = [item.width, item.height, item.length];
    return values.some((value) => value != null)
      ? values.map((value) => value ?? '—').join(' × ')
      : item.size || '—';
  }

  source(item: AiComponentItem): 'Extraído' | 'Calculado' | '—' {
    if (item.measurement_method === 'annotation' || (item.measurement_method === 'not_applicable' && !!item.raw_annotation)) {
      return 'Extraído';
    }
    return ['scale', 'calculated', 'estimated'].includes(item.measurement_method || '') ? 'Calculado' : '—';
  }

  private boxes(item: AiComponentItem, sheet: ProjectSheetInfo | undefined, sheetCount: number): ComponentBoundingBox[] {
    return (item.bboxes?.length ? item.bboxes : item.bbox ? [item.bbox] : []).filter((box) => {
      if (box.page && sheet?.page) {
        return box.page === sheet.page;
      }
      if (box.sheet_number && sheet?.sheet_number) {
        return box.sheet_number.toUpperCase() === sheet.sheet_number.toUpperCase();
      }
      return sheetCount === 1;
    });
  }

  private takeoffRows(t: AiEstimate) {
    return [
      { Campo: 'Tons', Valor: t.tonnage_total ?? 0 },
      { Campo: 'Package units', Valor: t.equipment?.['package_units'] ?? 0 },
      { Campo: 'PIU', Valor: t.equipment?.['piu_units'] ?? 0 },
      { Campo: 'VAV', Valor: t.equipment?.['vav_units'] ?? 0 },
      { Campo: 'FCU', Valor: t.equipment?.['fcu_units'] ?? 0 },
      { Campo: 'Supply diffusers', Valor: t.air_distribution?.['supply_diffusers'] ?? 0 },
      { Campo: 'Return grilles', Valor: t.air_distribution?.['return_grilles'] ?? 0 },
      { Campo: 'Transfer grilles', Valor: t.air_distribution?.['transfer_grilles'] ?? 0 },
    ];
  }

  private sheet(workbook: XLSX.WorkBook, rows: unknown[], name: string) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), name);
  }

  private clean(value: unknown): string {
    return String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  }

  private downloadText(content: string, name: string) {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  private percent(value?: number) {
    return `${Math.round((value ?? 0) * 100)}%`;
  }

  private currency(value: number) {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
  }

  private clamp(value: number) {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  }
}
