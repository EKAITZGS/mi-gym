# Fotos de progreso: «¿Se nota el cambio?» manda las 4 fotos (antes/ahora frontal y lateral) a la IA (simulada)
# y enseña el veredicto; se recuerda al volver a abrir. Y «Fotos» en «Claude o ChatGPT».
# Contra `VITE_CLOUD=off npm run build` + preview.
import os, json, sys, re
from playwright.sync_api import sync_playwright

URL = os.environ.get('URL', 'http://127.0.0.1:4173/')
SHOTS = os.path.join(os.path.dirname(__file__), 'shots')
B = 'Barbell_Bench_Press_-_Medium_Grip'
photos = [
    {'id': 'f1', 'date': '2026-11-01', 'pose': 'frontal'}, {'id': 'f2', 'date': '2026-11-29', 'pose': 'frontal'},
    {'id': 'l1', 'date': '2026-11-01', 'pose': 'lateral'}, {'id': 'l2', 'date': '2026-11-29', 'pose': 'lateral'},
]
seed = {
    'v': 2, 'setupDone': True, 'goals': {'kcal': 2200, 'protein': 150, 'aim': 'lose'},
    'plan': [{'id': 'd1', 'name': 'Pecho', 'weekday': 1, 'items': [{'id': 'i1', 'ex': B, 'sets': 3, 'reps': '8-10', 'drop': False}]}],
    'active': None,
    'sessions': [{'id': 's1', 'date': '2026-11-20', 'dayId': 'd1', 'dayName': 'Pecho', 'entries': {B: [{'w': '60', 'r': '10'}]}}],
    'body': {'weight': [{'date': '2026-11-01', 'kg': 82}, {'date': '2026-11-28', 'kg': 80.5}], 'waist': [{'date': '2026-11-01', 'cm': 90}, {'date': '2026-11-28', 'cm': 88}], 'photos': photos},
    'food': {}, 'myFoods': [], 'myExercises': [],
}
sent = []
def ai(route):
    r = route.request
    if r.method == 'GET':
        return route.fulfill(json={'ok': True})
    sent.append(json.loads(r.post_data))
    content = json.dumps({'veredicto': 'mejor', 'resumen': 'Se ve menos grasa en el abdomen y la cintura más marcada.', 'cambios': ['Abdomen más plano de perfil', 'Hombros algo más anchos'], 'consejo': 'Haz la próxima con la misma luz.'})
    route.fulfill(json={'choices': [{'message': {'content': content}}]})

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='es-ES', reduced_motion='reduce', service_workers='block', permissions=['clipboard-read', 'clipboard-write'])
    ctx.route(re.compile(r'https://[^/]*workers\.dev/'), lambda r: ai(r) if r.request.url.endswith('/ai') else r.abort())
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    page.goto(URL)
    page.evaluate("s => { localStorage.setItem('migym.v1', JSON.stringify(s)); localStorage.setItem('migym.aisrv', '1') }", seed)
    # fotos de ejemplo en IndexedDB (como las guarda la app: dataURL por id)
    page.evaluate("""ids => new Promise((res, rej) => {
      const r = indexedDB.open('migym-photos', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('photos')
      r.onsuccess = () => {
        const t = r.result.transaction('photos', 'readwrite')
        ids.forEach((id, i) => { const c = document.createElement('canvas'); c.width = 300; c.height = 400; const g = c.getContext('2d'); g.fillStyle = ['#c96','#b85','#9a7','#887'][i]; g.fillRect(0, 0, 300, 400); t.objectStore('photos').put(c.toDataURL('image/jpeg', 0.8), id) })
        t.oncomplete = () => res(); t.onerror = () => rej(t.error)
      }
    })""", [x['id'] for x in photos])
    page.reload()
    page.wait_for_selector('.tabbar')

    page.click('.tabbar button:has-text("Progreso")')
    page.locator('button:has-text("Fotos")').first.click()
    page.wait_for_selector('.ph-read')
    assert 'frontal del 01/11 con la del 29/11' in page.locator('.ph-read').inner_text()
    page.click('.ph-read button:has-text("Analizar con IA")')
    page.wait_for_selector('.ph-read .badge:has-text("Se nota mejora")')
    txt = page.locator('.ph-read').inner_text()
    assert 'menos grasa en el abdomen' in txt and 'Abdomen más plano de perfil' in txt and 'misma luz' in txt, txt
    page.locator('.ph-read').screenshot(path=os.path.join(SHOTS, 'photoread.png'))
    # lo que se mandó: 4 fotos con su etiqueta y el contexto de peso y cintura
    assert len(sent) == 1
    content = sent[0]['messages'][0]['content']
    imgs = [c for c in content if c['type'] == 'image_url']
    labels = [c['text'] for c in content if c['type'] == 'text'][1:]
    assert len(imgs) == 4 and all(i['image_url']['url'].startswith('data:image/jpeg') for i in imgs)
    assert labels == ['frontal ANTES (01-11-2026):', 'frontal AHORA (29-11-2026):', 'lateral ANTES (01-11-2026):', 'lateral AHORA (29-11-2026):'], labels
    assert 'Peso: 82 → 80,5 kg. Cintura: 90 → 88 cm.' in content[0]['text']
    # se recuerda al volver a abrir (sin volver a llamar a la IA)
    page.click('.sheet button[aria-label="Cerrar"]')
    page.locator('button:has-text("Fotos")').first.click()
    page.wait_for_selector('.ph-read .badge:has-text("Se nota mejora")')
    assert page.locator('.ph-read button:has-text("Volver a analizar")').count() == 1 and len(sent) == 1
    page.click('.sheet button[aria-label="Cerrar"]')

    # Claude o ChatGPT: chip «Fotos» → el texto pide compararlas y, al copiar, salen las 4 para adjuntar
    page.click('text=Analizar con Claude o ChatGPT')
    page.click('.sheet .chip:text-is("Fotos")')
    page.click('.ax-prev summary')
    assert '## Fotos de progreso' in page.locator('.ax-prev pre').inner_text()
    page.click('button:has-text("Copiar texto")')
    page.wait_for_selector('.ax-photos img >> nth=3')
    assert page.locator('.ax-photos img').count() == 4
    ctx.close()
    b.close()
print('photoread ok · errores:', errors)
sys.exit(1 if errors else 0)
