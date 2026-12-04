// Corre un comando con Firestore apuntando al emulador local.
//
// firebase-admin lee FIRESTORE_EMULATOR_HOST del entorno del proceso y, si
// esta definida, todas las lecturas y escrituras van al emulador en vez de al
// proyecto real. Se pone aqui y no en .env a proposito: en .env quedaria
// activa tambien para npm run dev normal y para los scripts que si deben tocar
// produccion, y el error no se notaria hasta que faltaran datos.
//
// Uso: node scripts/con-emulador.mjs <comando> [args...]
import { spawn } from 'node:child_process';

const HOST = '127.0.0.1:8080';
const [comando, ...args] = process.argv.slice(2);

if (!comando) {
  console.error('Uso: node scripts/con-emulador.mjs <comando> [args...]');
  process.exit(1);
}

try {
  await fetch(`http://${HOST}/`, { signal: AbortSignal.timeout(2000) });
} catch {
  console.error(`El emulador de Firestore no responde en ${HOST}. Levántalo antes con: npm run emulador`);
  process.exit(1);
}

console.log(`Firestore -> emulador en ${HOST} (producción no se toca).`);

// shell: true para que en Windows resuelva los .cmd de node_modules/.bin
// (astro, tsx) igual que lo hace npm run.
// La linea se arma a mano porque Node desaconseja pasar args sueltos con
// shell: true (los concatena sin escapar); aqui se citan los que llevan espacios.
const linea = [comando, ...args].map((parte) => (/\s/.test(parte) ? `"${parte}"` : parte)).join(' ');
const hijo = spawn(linea, {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, FIRESTORE_EMULATOR_HOST: HOST },
});

hijo.on('exit', (codigo) => process.exit(codigo ?? 0));
