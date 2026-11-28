import { Controller, Get } from '@nestjs/common';
import { config } from '../config.js';
import { CATALOG, requiredKey } from './catalog.js';

@Controller('agents')
export class AgentsController {
  /** Agents and models the user can pick: only those whose API key is set in .env. */
  @Get()
  list() {
    return Object.entries(CATALOG)
      .map(([id, a]) => ({ id, label: a.label, models: a.models.filter((m) => config[requiredKey(m.id)]) }))
      .filter((a) => a.models.length > 0);
  }
}
