import { Controller, Get } from '@nestjs/common';
import { CATALOG } from './catalog.js';

@Controller('agents')
export class AgentsController {
  @Get()
  list() {
    return Object.entries(CATALOG).map(([id, a]) => ({ id, label: a.label, models: a.models }));
  }
}
