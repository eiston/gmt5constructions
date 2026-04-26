import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { LidarController } from './lidar/lidar.controller';
import { LidarService } from './lidar/lidar.service';

@Module({
  imports: [],
  controllers: [AppController, LidarController],
  providers: [LidarService],
})
export class AppModule {}
