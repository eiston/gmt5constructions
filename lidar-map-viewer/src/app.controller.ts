import { Controller, Get, Header } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  getIndex(): string {
    return `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta http-equiv="refresh" content="0; url=/index.html" />
    <title>Redirecting...</title>
  </head>
  <body>
    <a href="/index.html">Open the LiDAR viewer</a>
  </body>
</html>
`.trim();
  }

  @Get('app-config.js')
  @Header('Content-Type', 'application/javascript; charset=utf-8')
  getAppConfig(): string {
    const googleMapsApiKey = JSON.stringify(
      process.env.GOOGLE_MAPS_API_KEY ?? '',
    );

    return `window.APP_CONFIG = { googleMapsApiKey: ${googleMapsApiKey} };`;
  }
}
