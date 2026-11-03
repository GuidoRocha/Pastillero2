import { loadLocalEnvFile } from '../../src/shared/env-file.js';

// En local las credenciales de la base salen del `.env`; en CI, del entorno del runner.
loadLocalEnvFile();
