import { describe, expect, it } from 'vitest';
import {
  fetchPublicUrl,
  findPreviewImage,
  isPrivateHost,
  isPrivateIp,
  resolvePublicHost,
  safeUrl,
} from '../../../api/imagen.js';

/**
 * El proxy del banner corre en el servidor, así que puede pedir URLs
 * arbitrarias: tiene que negarse a tocar la red interna y saber sacar la
 * imagen de un HTML real (es lo que hace que un pin de Pinterest funcione).
 */
describe('proxy de imágenes', () => {
  it('no deja pedir direcciones internas', () => {
    expect(isPrivateHost('localhost')).toBe(true);
    expect(isPrivateHost('127.0.0.1')).toBe(true);
    expect(isPrivateHost('10.0.0.5')).toBe(true);
    expect(isPrivateHost('192.168.1.10')).toBe(true);
    expect(isPrivateHost('169.254.169.254')).toBe(true); // metadatos de nube
    expect(isPrivateHost('172.20.0.1')).toBe(true);
    expect(isPrivateHost('cdn.pinterest.com')).toBe(false);
  });

  it('bloquea IPv6 local, unique-local y direcciones mapeadas a IPv4 privada', () => {
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('fd12:3456:789a::1')).toBe(true);
    expect(isPrivateIp('::ffff:192.168.1.10')).toBe(true);
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
    expect(safeUrl('http://[::1]/')).toBeNull();
    expect(safeUrl('http://[fd00::1]/')).toBeNull();
  });

  it('solo acepta http(s)', () => {
    expect(safeUrl('https://pin.it/1WFJhGyD4')).not.toBeNull();
    expect(safeUrl('file:///etc/passwd')).toBeNull();
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('http://127.0.0.1:5432')).toBeNull();
    expect(safeUrl('https://images.example:8443/banner.png')).toBeNull();
    expect(safeUrl('https://user:secret@images.example/banner.png')).toBeNull();
    expect(safeUrl('no es una url')).toBeNull();
  });

  it('mantiene la validación aunque el llamador entregue un objeto URL', async () => {
    await expect(fetchPublicUrl(new URL('http://[::1]/'))).rejects.toThrow('URL no permitida');
  });

  it('rechaza un dominio que resuelve a una IP interna o mezcla IPs públicas y privadas', async () => {
    const resolveToLoopback = async () => [{ address: '127.0.0.1', family: 4 }];
    const resolveToMixed = async () => [
      { address: '1.1.1.1', family: 4 },
      { address: '169.254.169.254', family: 4 },
    ];

    await expect(resolvePublicHost('imagenes.example', resolveToLoopback)).rejects.toThrow(
      'red no pública',
    );
    await expect(resolvePublicHost('imagenes.example', resolveToMixed)).rejects.toThrow(
      'red no pública',
    );
  });

  it('acepta únicamente resultados DNS públicos y conserva la IP que se debe anclar', async () => {
    const resolvePublic = async () => [
      { address: '1.1.1.1', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ];

    await expect(resolvePublicHost('imagenes.example', resolvePublic)).resolves.toEqual([
      { address: '1.1.1.1', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ]);
  });

  it('saca la imagen de una página que la anuncia con og:image', () => {
    const html = `
      <html><head>
        <meta property="og:image" content="https://i.pinimg.com/736x/aa/bb.jpg" />
        <meta name="twitter:image" content="https://ignorada.example/x.jpg" />
      </head></html>`;
    expect(findPreviewImage(html, 'https://www.pinterest.com/pin/1/')).toBe(
      'https://i.pinimg.com/736x/aa/bb.jpg',
    );
  });

  it('resuelve rutas relativas contra la página', () => {
    const html = '<meta property="og:image" content="/media/banner.png">';
    expect(findPreviewImage(html, 'https://ejemplo.com/pin/9')).toBe(
      'https://ejemplo.com/media/banner.png',
    );
  });

  it('sin og:image devuelve null en vez de inventarse una', () => {
    expect(findPreviewImage('<html><body>nada</body></html>', 'https://ejemplo.com')).toBeNull();
  });
});
