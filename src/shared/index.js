/* Expone lo compartido a los scripts que todavía no son módulos. */
import * as format from './format.js';

window.Visor.format = format;

/* un solo enrutador para toda la app */
import { createRouter } from '../app/router.js';
window.Visor.router = createRouter(history, window);

import { createNav, svgIcon } from '../app/nav.js';
window.Visor.nav = createNav(document.querySelector('.wrap > header'));
window.Visor.svgIcon = svgIcon;
