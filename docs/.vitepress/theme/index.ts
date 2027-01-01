import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme-without-fonts';

// After the theme, because these files replace some of its styles.
import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';
import '@fontsource/mukta/800.css';
import './style.css';

import OcrPlayground from './playground/OcrPlayground.vue';

export default {
  extends: DefaultTheme,
  enhanceApp: ({ app }) => {
    app.component('OcrPlayground', OcrPlayground);
  },
} satisfies Theme;
