import { BadRequestException, PipeTransform } from '@nestjs/common';
import { z } from 'zod';

// Validates a request body against a zod schema and returns the parsed value.
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) throw new BadRequestException(z.prettifyError(result.error));
    return result.data;
  }
}
