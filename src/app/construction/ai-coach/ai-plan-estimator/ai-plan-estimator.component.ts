import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { AiPlanTakeoffResult } from './ai-plan-estimator.types';
import { GroqPlanEstimatorService } from './groq-plan-estimator.service';

@Component({
  selector: 'app-ai-plan-estimator',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatTableModule
  ],
  templateUrl: './ai-plan-estimator.component.html',
  styleUrl: './ai-plan-estimator.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AiPlanEstimatorComponent {
  private readonly fb = inject(FormBuilder);
  private readonly groq = inject(GroqPlanEstimatorService);
  private readonly snackBar = inject(MatSnackBar);

  readonly form = this.fb.group({
    projectName: ['', Validators.required],
    clientName: ['', Validators.required],
    jobsiteLocation: ['', Validators.required],
    notes: [''],
    assumptions: ['']
  });

  selectedPdf: File | null = null;
  loading = false;
  apiWarning = '';
  analysisError = '';
  result: AiPlanTakeoffResult | null = null;

  readonly takeoffColumns = ['item', 'quantity', 'unit', 'notes'];

  onPlanSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedPdf = input.files?.[0] ?? null;
  }

  async analyzePlans(): Promise<void> {
    this.analysisError = '';
    this.apiWarning = '';

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    if (!this.selectedPdf) {
      this.analysisError = 'Upload a mechanical plans PDF before analysis.';
      return;
    }

    if (!this.groq.getApiKeyFromStorage()) {
      this.apiWarning = 'Groq API key not found. Set localStorage key GROQ_API_KEY to run analysis.';
      this.result = {
        summary: 'AI analysis is blocked until API key is configured.',
        confidence: 0,
        warnings: [this.apiWarning, 'Manual takeoff review is still required.'],
        assumptions: ['No AI extraction executed due to missing API key.'],
        notes: 'Configure GROQ_API_KEY in local storage and retry.',
        takeoff: []
      };
      return;
    }

    this.loading = true;
    this.result = null;

    try {
      const value = this.form.getRawValue();
      // TODO: Re-enable iBider PDF page extraction workflow once pdfjs-dist compatibility is approved in this workspace.
      this.result = await this.groq.analyze({
        projectName: value.projectName ?? '',
        clientName: value.clientName ?? '',
        jobsiteLocation: value.jobsiteLocation ?? '',
        notes: value.notes ?? '',
        assumptions: value.assumptions ?? '',
        fileName: this.selectedPdf.name
      });

      if (!this.result.warnings.length) {
        this.result.warnings = ['Manual estimator validation required before bid finalization.'];
      }
    } catch (error) {
      this.analysisError = error instanceof Error ? error.message : 'AI analysis failed.';
      this.snackBar.open('Unable to analyze plans. Review API key and try again.', 'Close', { duration: 6000 });
    } finally {
      this.loading = false;
    }
  }

  confidencePercent(value: number | undefined): string {
    return `${Math.round((value ?? 0) * 100)}%`;
  }
}
