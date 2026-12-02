import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { putVerifiedObject } from "../src/lib/stored-object";
import { startS3Stub } from "./s3-stub";

// The checksummed object write of src/lib/stored-object.ts (#1417), against stubbed stores.

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function media(name: string) {
  const bytes = randomBytes(32), sha = sha256(bytes);
  const target = { sha256: sha, bucket: "media", object_key: `${name}/${sha}.png`, content_type: "image/png" };
  return { bytes, target, path: `media/${target.object_key}` };
}

test("each store's checksum-mismatch error becomes the integrity error; any other PUT error passes through (#1417)", async () => {
  const object = media("a");
  const stored = { bucket: object.target.bucket, key: object.target.object_key, sha256: object.target.sha256, contentType: "image/png" };
  const refusing = (name: string) => ({ send: async () => { throw Object.assign(new Error(name), { name, $metadata: { httpStatusCode: 400 } }); } }) as unknown as Pick<S3Client, "send">;
  for (const name of ["BadDigest", "XAmzContentChecksumMismatch", "XAmzContentSHA256Mismatch"]) {
    await assert.rejects(putVerifiedObject(refusing(name), stored, object.bytes), (error: Error) => {
      assert.equal(error.message, `Stored media integrity failed: ${object.target.object_key}`, name);
      assert.equal((error.cause as Error | undefined)?.name, name);
      return true;
    });
  }
  await assert.rejects(putVerifiedObject(refusing("InvalidRequest"), stored, object.bytes), { name: "InvalidRequest" });
});

test("the real S3 client with its default checksum setting sends only the explicit ChecksumSHA256, which the stub validates (#1417)", async () => {
  // Pins what the writers rely on across SDK upgrades: objectStorage() builds its client without checksum options, and with
  // an x-amz-checksum-* header present the SDK adds no checksum of its own and no aws-chunked trailer (the stub answers
  // both 501). The environment override is lifted for the test; the SDK reads it lazily, at the first request.
  const override = process.env.AWS_REQUEST_CHECKSUM_CALCULATION;
  delete process.env.AWS_REQUEST_CHECKSUM_CALCULATION;
  const stub = await startS3Stub();
  const client = new S3Client({ endpoint: stub.url, region: "us-east-1", forcePathStyle: true, maxAttempts: 1,
    credentials: { accessKeyId: "test", secretAccessKey: "test-secret" } });
  try {
    const object = media("real");
    const stored = { bucket: object.target.bucket, key: object.target.object_key, sha256: object.target.sha256, contentType: "image/png" };
    assert.equal(await putVerifiedObject(client, stored, object.bytes), "acknowledged");
    assert.equal(stub.unsupported.length, 0, stub.unsupported.join(", "));
    assert.deepEqual(stub.checksummedPuts, [object.path]);
    assert.deepEqual(stub.gets, []);
    assert.deepEqual(stub.objects.get(object.path)?.bytes, object.bytes);
    // Non-vacuity: without the explicit checksum this default client adds one of its own (CRC32 today), which the stub
    // refuses. A request_checksum_calculation=when_required in ~/.aws/config fails here instead of passing vacuously.
    const other = media("default");
    await assert.rejects(client.send(new PutObjectCommand({ Bucket: other.target.bucket, Key: other.target.object_key, Body: other.bytes })));
    assert.equal(stub.unsupported.length, 1);
    assert.ok(stub.unsupported[0].startsWith(`PUT ${other.path} (x-amz-checksum-`), stub.unsupported[0]);
  } finally {
    client.destroy();
    await stub.close();
    if (override !== undefined) process.env.AWS_REQUEST_CHECKSUM_CALCULATION = override;
  }
});
