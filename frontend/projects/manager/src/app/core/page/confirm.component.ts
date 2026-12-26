import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

export interface Question {
  readonly title: string;
  readonly text: string;
  /** What the button that does it says. */
  readonly yes: string;
  readonly no: string;
}

@Component({
  selector: 'app-confirm',
  imports: [MatDialogModule],
  template: `
    <div class="dialog">
      <h2 mat-dialog-title class="dialog__title">{{ question.title }}</h2>
      <p class="dialog__text">{{ question.text }}</p>
      <div class="dialog__actions">
        <button type="button" class="button" cdkFocusInitial [mat-dialog-close]="false">
          {{ question.no }}
        </button>
        <button type="button" class="button button--primary" [mat-dialog-close]="true">
          {{ question.yes }}
        </button>
      </div>
    </div>
  `,
})
export class ConfirmComponent {
  protected readonly question = inject<Question>(MAT_DIALOG_DATA);
}

/** Closing the dialog in any other way means no. */
export async function confirmed(dialogs: MatDialog, question: Question): Promise<boolean> {
  const dialog = dialogs.open<ConfirmComponent, Question, boolean>(ConfirmComponent, {
    data: question,
    panelClass: 'sheet',
  });
  return (await firstValueFrom(dialog.afterClosed())) === true;
}
