import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { AdminSettingsController } from './admin-settings.controller';
import { PrismaModule } from '../common/prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [UsersController, AdminSettingsController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
