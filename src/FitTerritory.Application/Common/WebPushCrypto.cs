using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.IdentityModel.Tokens;

namespace FitTerritory.Application.Common;

// The two parts of web push that need cryptography: encrypting a message so that only the
// person's browser can read it (RFC 8291) and signing who sends it (RFC 8292, "VAPID").
public static class WebPushCrypto
{
    public static (string PublicKey, string PrivateKey) NewKeys()
    {
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var p = key.ExportParameters(true);
        return (Base64UrlEncoder.Encode(Point(p)), Base64UrlEncoder.Encode(p.D!));
    }

    // Throws when a browser's keys are not usable.
    public static void CheckBrowserKeys(string p256dh, string auth)
    {
        using var _ = Import(Base64UrlEncoder.DecodeBytes(p256dh));
        if (Base64UrlEncoder.DecodeBytes(auth).Length != 16) throw new CryptographicException("Invalid secret.");
    }

    public static byte[] Encrypt(byte[] text, string p256dh, string auth)
    {
        using var own = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        return Encrypt(text, p256dh, auth, own, RandomNumberGenerator.GetBytes(16));
    }

    public static byte[] Encrypt(byte[] text, string p256dh, string auth, ECDiffieHellman own, byte[] salt)
    {
        var browserPoint = Base64UrlEncoder.DecodeBytes(p256dh);
        var ownPoint = Point(own.ExportParameters(false));
        using var browser = Import(browserPoint);
        var shared = own.DeriveRawSecretAgreement(browser.PublicKey);

        byte[] info = [.. "WebPush: info\0"u8, .. browserPoint, .. ownPoint];
        var secret = HKDF.DeriveKey(HashAlgorithmName.SHA256, shared, 32, Base64UrlEncoder.DecodeBytes(auth), info);
        var key = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 16, salt, "Content-Encoding: aes128gcm\0"u8.ToArray());
        var nonce = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 12, salt, "Content-Encoding: nonce\0"u8.ToArray());

        byte[] padded = [.. text, 2]; // 2 marks the last (here: only) record
        var sealedText = new byte[padded.Length];
        var tag = new byte[16];
        using (var aes = new AesGcm(key, 16)) aes.Encrypt(nonce, padded, sealedText, tag);

        var size = new byte[4];
        BinaryPrimitives.WriteInt32BigEndian(size, 4096);
        return [.. salt, .. size, (byte)ownPoint.Length, .. ownPoint, .. sealedText, .. tag];
    }

    public static string Authorization(Uri endpoint, string contact, string publicKey, string privateKey, DateTime now)
    {
        var point = Base64UrlEncoder.DecodeBytes(publicKey);
        using var key = ECDsa.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint { X = point[1..33], Y = point[33..] },
            D = Base64UrlEncoder.DecodeBytes(privateKey)
        });
        var claims = JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["aud"] = endpoint.GetLeftPart(UriPartial.Authority),
            ["exp"] = new DateTimeOffset(now).AddHours(12).ToUnixTimeSeconds(),
            ["sub"] = contact
        });
        var head = Base64UrlEncoder.Encode("{\"typ\":\"JWT\",\"alg\":\"ES256\"}") + "." + Base64UrlEncoder.Encode(claims);
        var signature = key.SignData(Encoding.ASCII.GetBytes(head), HashAlgorithmName.SHA256);
        return $"vapid t={head}.{Base64UrlEncoder.Encode(signature)}, k={publicKey}";
    }

    private static ECDiffieHellman Import(byte[] point)
    {
        if (point.Length != 65 || point[0] != 4) throw new CryptographicException("Invalid key.");
        return ECDiffieHellman.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint { X = point[1..33], Y = point[33..] }
        });
    }

    private static byte[] Point(ECParameters p) => [4, .. p.Q.X!, .. p.Q.Y!];
}
