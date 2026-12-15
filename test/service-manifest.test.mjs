import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const config = readFileSync(new URL('../src/config.xml', import.meta.url), 'utf8');

test('the companion service is packaged with the web.service feature', () => {
    assert.match(config, /<feature\s+name="http:\/\/tizen\.org\/feature\/web\.service"\s*\/>/);
});

test('the companion service keeps the package-prefixed ID Tizen launches', () => {
    const app = config.match(/<tizen:application\b([^>]*)\/>/);
    const service = config.match(/<tizen:service\b([^>]*)>([\s\S]*?)<\/tizen:service>/);
    assert.ok(app, 'main application declaration exists');
    assert.ok(service, 'companion service declaration exists');
    const packageId = app[1].match(/\bpackage="([^"]+)"/)?.[1];
    const serviceId = service[1].match(/\bid="([^"]+)"/)?.[1];
    assert.equal(packageId, 'Arn0Lnchr0');
    assert.equal(serviceId, packageId + '.svc');
    assert.match(service[1], /\bon-boot="true"/);
    assert.match(service[1], /\bauto-restart="true"/);
    assert.match(service[2], /<tizen:content\s+src="service\/main\.js"\s*\/>/);
});

test('the package declares the Tizen 10 background-service metadata', () => {
    // Tizen 10's wrt-service-launcher rejects a service package without this key, so
    // boot and auto-restart fail until the app starts the service itself.
    const metadata = config.match(
        /<tizen:metadata\s+key="http:\/\/samsung\.com\/tv\/metadata\/allow\.bgservice"\s+value="true"\s*\/>/
    );
    assert.ok(metadata, 'allow.bgservice metadata is declared at widget level');
});
