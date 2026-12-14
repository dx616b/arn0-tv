import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const config = readFileSync(new URL('../src/config.xml', import.meta.url), 'utf8');

test('the companion service declares the Tizen web-service type and package-prefixed ID', () => {
    assert.match(config, /<feature\s+name="http:\/\/tizen\.org\/feature\/web\.service"\s*\/>/);
    const app = config.match(/<tizen:application\b([^>]*)\/>/);
    const service = config.match(/<tizen:service\b([^>]*)>([\s\S]*?)<\/tizen:service>/);
    assert.ok(app, 'main application declaration exists');
    assert.ok(service, 'companion service declaration exists');
    const packageId = app[1].match(/\bpackage="([^"]+)"/)?.[1];
    const serviceId = service[1].match(/\bid="([^"]+)"/)?.[1];
    assert.equal(packageId, 'Arn0Lnchr0');
    assert.equal(serviceId, packageId + '.svc');
    assert.match(service[1], /\btype="ui"/);
    assert.match(service[2], /<tizen:content\s+src="service\/main\.js"\s*\/>/);
    assert.match(service[2], /<tizen:name>Arn0\+ Companion<\/tizen:name>/);
});
