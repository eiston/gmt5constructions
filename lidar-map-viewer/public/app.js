const PANEL_COLORS = [
  '#1a73e8',
  '#34a853',
  '#fbbc04',
  '#ea4335',
  '#7e57c2',
  '#00acc1',
];

const appState = {
  autocomplete: null,
  geocoder: null,
  map: null,
  marker: null,
  panelPolygons: [],
  propertyPolygon: null,
};

const elements = {
  addressSearch: document.getElementById('address-search'),
  featureCard: document.getElementById('feature-card'),
  panelOpacity: document.getElementById('raster-opacity'),
  searchButton: document.getElementById('search-button'),
  statusDetail: document.getElementById('status-detail'),
  statusPill: document.getElementById('status-pill'),
};

bootstrap().catch((error) => {
  updateStatus('Viewer failed', error.message, true);
});

async function bootstrap() {
  const apiKey = window.APP_CONFIG?.googleMapsApiKey;
  if (!apiKey) {
    updateStatus(
      'Missing Google Maps key',
      'Set GOOGLE_MAPS_API_KEY in lidar-map-viewer/.env before starting the app.',
      true,
    );
    return;
  }

  await loadGoogleMaps(apiKey);
  appState.map = createMap();
  appState.geocoder = new google.maps.Geocoder();
  appState.marker = new google.maps.Marker({
    map: appState.map,
    visible: false,
  });
  initializeAutocomplete();
  bindUi();
  updateStatus(
    'Ready',
    'Search for an address to segment roof panels from aerial imagery and LiDAR.',
  );
}

function bindUi() {
  elements.searchButton.addEventListener('click', () => {
    void searchAddress(elements.addressSearch.value);
  });

  elements.addressSearch.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void searchAddress(elements.addressSearch.value);
    }
  });

  elements.panelOpacity.addEventListener('input', syncPanelOpacity);
}

function createMap() {
  return new google.maps.Map(document.getElementById('map'), {
    center: { lat: 43.6532, lng: -79.3832 },
    zoom: 12,
    mapTypeId: 'satellite',
    fullscreenControl: false,
    mapTypeControl: false,
    rotateControl: false,
    scaleControl: true,
    streetViewControl: false,
    tilt: 0,
    zoomControl: true,
  });
}

function initializeAutocomplete() {
  appState.autocomplete = new google.maps.places.Autocomplete(
    elements.addressSearch,
    {
      fields: ['formatted_address', 'geometry', 'name'],
      componentRestrictions: { country: 'ca' },
    },
  );

  appState.autocomplete.addListener('place_changed', () => {
    const place = appState.autocomplete.getPlace();
    if (!place.geometry?.location) {
      return;
    }

    void focusLocation({
      address:
        place.formatted_address || place.name || elements.addressSearch.value,
      location: place.geometry.location,
    });
  });
}

async function searchAddress(query) {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    updateStatus('Missing address', 'Enter an address before searching.', true);
    return;
  }

  updateStatus('Searching', `Finding ${trimmedQuery}.`);
  const { results } = await appState.geocoder.geocode({
    address: trimmedQuery,
  });
  const firstResult = results?.[0];
  if (!firstResult?.geometry?.location) {
    updateStatus(
      'Address not found',
      'Google Maps could not resolve that address.',
      true,
    );
    return;
  }

  elements.addressSearch.value = firstResult.formatted_address;
  await focusLocation({
    address: firstResult.formatted_address,
    location: firstResult.geometry.location,
  });
}

async function focusLocation({ address, location }) {
  appState.map.panTo(location);
  appState.map.setZoom(20);
  appState.marker.setPosition(location);
  appState.marker.setVisible(true);
  clearCurrentGeometry();

  updateStatus(
    'Analyzing roof',
    'Segmenting roof panels from aerial imagery and LiDAR points.',
  );
  const analysis = await fetchRoofPitch(location);
  renderPropertyFootprint(
    analysis.analysis.inferredRoofOutline || analysis.building.ring,
  );
  renderRoofPanels(analysis.analysis.roofPanels);
  renderLocationDetails({ address, analysis, location });
  updateStatus(
    'Panels ready',
    `${analysis.analysis.roofPanels.length} roof panels found. Total roof area ${analysis.analysis.totalRoofAreaSqm.toFixed(1)} m².`,
  );
}

async function fetchRoofPitch(location) {
  const params = new URLSearchParams({
    lat: String(location.lat()),
    lng: String(location.lng()),
  });
  const response = await fetch(`/api/lidar/roof-pitch?${params.toString()}`);
  if (!response.ok) {
    throw new Error('Failed to segment roof panels from aerial imagery and LiDAR');
  }

  return response.json();
}

function clearCurrentGeometry() {
  appState.panelPolygons.forEach((polygon) => polygon.setMap(null));
  appState.panelPolygons = [];
  if (appState.propertyPolygon) {
    appState.propertyPolygon.setMap(null);
    appState.propertyPolygon = null;
  }
}

function renderPropertyFootprint(ring) {
  appState.propertyPolygon = new google.maps.Polygon({
    paths: ring,
    strokeColor: '#ffffff',
    strokeOpacity: 1,
    strokeWeight: 2,
    fillColor: '#ffffff',
    fillOpacity: 0.02,
    map: appState.map,
    zIndex: 1000,
  });
}

function renderRoofPanels(panels) {
  const fillOpacity = Number(elements.panelOpacity.value) / 100;
  appState.panelPolygons = panels.map((panel, index) => {
    const color = PANEL_COLORS[index % PANEL_COLORS.length];
    const polygon = new google.maps.Polygon({
      paths: panel.ring,
      strokeColor: color,
      strokeOpacity: 1,
      strokeWeight: 2,
      fillColor: color,
      fillOpacity,
      map: appState.map,
      zIndex: 1100 + index,
    });

    polygon.addListener('click', () => {
      renderFeatureCard(renderPanelCard(panel, index + 1));
    });

    return polygon;
  });
}

function syncPanelOpacity() {
  const fillOpacity = Number(elements.panelOpacity.value) / 100;
  appState.panelPolygons.forEach((polygon) =>
    polygon.setOptions({ fillOpacity }),
  );
}

function renderLocationDetails({ address, analysis, location }) {
  const panelRows = analysis.analysis.roofPanels
    .map(
      (panel, index) => `
        <div class="detail-row"><strong>Panel ${index + 1}:</strong> ${panel.areaSqm.toFixed(1)} m² at ${panel.pitchDegrees}° pitch</div>
      `,
    )
    .join('');
  const debugImages = analysis.analysis.debugImages
    ? `
      <div class="debug-grid">
        ${analysis.analysis.debugImages.steps
          .map(
            (step) => `
              <div class="debug-block">
                <div class="debug-label">${escapeHtml(step.label)}</div>
                <img class="debug-image" src="${step.imageDataUrl}" alt="${escapeHtml(step.label)}" />
              </div>
            `,
          )
          .join('')}
      </div>
      <div class="detail-row"><strong>Candidate lines:</strong> ${analysis.analysis.debugImages.candidateLineCount}</div>
    `
    : '';

  renderFeatureCard(`
    <h2 class="detail-title">${escapeHtml(address)}</h2>
    <div class="detail-row"><strong>Lat/Lng:</strong> ${location.lat().toFixed(6)}, ${location.lng().toFixed(6)}</div>
    <div class="detail-row"><strong>Total roof area:</strong> ${analysis.analysis.totalRoofAreaSqm.toFixed(1)} m²</div>
    <div class="detail-row"><strong>Panels found:</strong> ${analysis.analysis.roofPanels.length}</div>
    <div class="detail-row"><strong>Building height:</strong> ${analysis.analysis.buildingHeightMeters} m</div>
    <div class="detail-row"><strong>Confidence:</strong> ${escapeHtml(analysis.analysis.confidence)}</div>
    <div class="detail-row"><strong>Outline source:</strong> ${analysis.analysis.inferredRoofOutline ? 'LiDAR-derived roof outline' : 'Imported building footprint'}</div>
    <div class="detail-row"><strong>Tile:</strong> ${escapeHtml(analysis.tile.tileName)}</div>
    ${debugImages}
    ${panelRows}
  `);
}

function renderPanelCard(panel, panelNumber) {
  return `
    <h2 class="detail-title">Roof Panel ${panelNumber}</h2>
    <div class="detail-row"><strong>Area:</strong> ${panel.areaSqm.toFixed(1)} m²</div>
    <div class="detail-row"><strong>Pitch:</strong> ${panel.pitchDegrees}°</div>
    <div class="detail-row"><strong>Aspect:</strong> ${panel.aspectDegrees}°</div>
    <div class="detail-row"><strong>RMSE:</strong> ${panel.rmseMeters} m</div>
    <div class="detail-row"><strong>Inliers:</strong> ${panel.inlierCount}</div>
  `;
}

function renderFeatureCard(html) {
  elements.featureCard.innerHTML = html;
}

function updateStatus(title, detail, isError = false) {
  elements.statusPill.textContent = title;
  elements.statusDetail.textContent = detail;
  elements.statusPill.style.background = isError
    ? 'rgba(217, 48, 37, 0.12)'
    : 'rgba(26, 115, 232, 0.1)';
  elements.statusPill.style.color = isError ? '#d93025' : '#1a73e8';
}

function loadGoogleMaps(apiKey) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Google Maps API failed to load'));
    document.head.appendChild(script);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
