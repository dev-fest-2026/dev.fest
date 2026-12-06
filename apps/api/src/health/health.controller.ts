import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { InjectDisk, type StorageDisk } from '@nestjs/storage';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { MEDIA_DISK } from '../storage/media-disk.js';

type Check = 'up' | 'down';

@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectDisk(MEDIA_DISK) private readonly mediaDisk: StorageDisk,
  ) {}

  @Public()
  @Get()
  async check() {
    const [database, storage] = await Promise.all([
      this.probe(() => this.dataSource.query('SELECT 1')),
      this.probe(() => this.mediaDisk.list({ limit: 1 })),
    ]);
    const body = { status: database === 'up' && storage === 'up' ? 'ok' : 'error', database, storage };
    if (body.status !== 'ok') throw new ServiceUnavailableException(body);
    return body;
  }

  private async probe(fn: () => Promise<unknown>): Promise<Check> {
    try {
      await fn();
      return 'up';
    } catch {
      return 'down';
    }
  }
}
