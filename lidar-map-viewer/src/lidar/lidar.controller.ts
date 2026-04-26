import { Controller, Get, Query } from '@nestjs/common';
import { LidarService } from './lidar.service';

@Controller('api/lidar')
export class LidarController {
  constructor(private readonly lidarService: LidarService) {}

  @Get('summary')
  getSummary() {
    return this.lidarService.getSummary();
  }

  @Get('packages')
  getPackages(@Query('project') project?: string) {
    return this.lidarService.getPackages(project);
  }

  @Get('tiles')
  getTiles(
    @Query('bbox') bbox?: string,
    @Query('package') packageName?: string,
    @Query('project') project?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.lidarService.getTiles({
      bbox: this.parseBbox(bbox),
      packageName,
      project,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
      downloadableOnly: true,
    });
  }

  @Get('roof-pitch')
  getRoofPitch(
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
    @Query('edgeMethod') edgeMethod?: string,
    @Query('cannyLow') cannyLow?: string,
    @Query('cannyHigh') cannyHigh?: string,
    @Query('seamOffset') seamOffset?: string,
    @Query('boundaryMargin') boundaryMargin?: string,
  ) {
    const parsedLat = lat ? Number(lat) : Number.NaN;
    const parsedLng = lng ? Number(lng) : Number.NaN;

    if (Number.isNaN(parsedLat) || Number.isNaN(parsedLng)) {
      throw new Error('lat and lng are required');
    }

    return this.lidarService.getRoofPitch(parsedLat, parsedLng, {
      boundaryMarginMeters: boundaryMargin ? Number(boundaryMargin) : undefined,
      cannyHigh: cannyHigh ? Number(cannyHigh) : undefined,
      cannyLow: cannyLow ? Number(cannyLow) : undefined,
      edgeMethod,
      seamOffset: seamOffset ? Number(seamOffset) : undefined,
    });
  }

  private parseBbox(bbox?: string) {
    if (!bbox) {
      return undefined;
    }

    const values = bbox.split(',').map((value) => Number(value.trim()));
    if (values.length !== 4 || values.some((value) => Number.isNaN(value))) {
      return undefined;
    }

    return {
      minLng: values[0],
      minLat: values[1],
      maxLng: values[2],
      maxLat: values[3],
    };
  }
}
