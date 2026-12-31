void import('./main.js').catch((error: unknown) => {
  console.error(error);
  const { app, dialog }: typeof import('electron') = require('electron');
  dialog.showErrorBox('Knowledge Canvas', 'アプリの起動に失敗しました。');
  app.exit(1);
});
