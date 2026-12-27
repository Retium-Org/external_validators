// Post-quantum identity for the validator app: a byte-for-byte mirror of the
// node's `core/pq_sig.rs` and `core/key_utils.rs` (ML-DSA-44, same crate and
// version), so a key made here is the same identity the node loads from
// `identity/validator.sk`. The app signs nothing itself: transactions are
// signed by the pack's `retium_sign.exe`.
//
// Key file   : b"RTSK" || SIG_VERSION || 32-byte seed          (37 bytes)
// Public key : ML-DSA-44 encoded verifying key                 (1312 bytes)
// Address    : "rete" || hex(H) || hex(blake3("retium.addr.v1" || H)[..2]),
//              H = blake3(public key)                          (72 chars)

use ml_dsa::{Keypair as _, MlDsa44};

pub const SIG_VERSION: u8 = 2;
pub const SEED_LEN: usize = 32;
pub const KEY_FILE_MAGIC: &[u8; 4] = b"RTSK";
pub const KEY_FILE_LEN: usize = 4 + 1 + SEED_LEN;

const ADDRESS_PREFIX: &str = "rete";
const ADDRESS_CHECKSUM_DOMAIN: &[u8] = b"retium.addr.v1";

type Params = MlDsa44;

/// An ML-DSA-44 signing key, owned by its 32-byte seed.
pub struct Identity {
    seed: [u8; SEED_LEN],
    inner: ml_dsa::SigningKey<Params>,
}

impl Identity {
    /// Deterministic key generation from a 32-byte seed (FIPS 204 KeyGen_internal),
    /// the same call the node makes.
    pub fn from_seed(seed: &[u8; SEED_LEN]) -> Self {
        let xi = ml_dsa::B32::try_from(&seed[..]).expect("SEED_LEN is 32");
        let inner = ml_dsa::SigningKey::<Params>::from_seed(&xi);
        Self { seed: *seed, inner }
    }

    /// Fresh key from the OS RNG.
    pub fn generate() -> Self {
        use rand::RngCore;
        let mut seed = [0u8; SEED_LEN];
        rand::rngs::OsRng.fill_bytes(&mut seed);
        Self::from_seed(&seed)
    }

    pub fn seed(&self) -> [u8; SEED_LEN] {
        self.seed
    }

    pub fn public_key_bytes(&self) -> Vec<u8> {
        self.inner.verifying_key().encode()[..].to_vec()
    }

    pub fn public_key_hex(&self) -> String {
        hex::encode(self.public_key_bytes())
    }

    pub fn address(&self) -> String {
        address_from_hash(blake3::hash(&self.public_key_bytes()).as_bytes())
    }
}

pub fn address_from_hash(hash: &[u8; 32]) -> String {
    let mut c = blake3::Hasher::new();
    c.update(ADDRESS_CHECKSUM_DOMAIN);
    c.update(hash);
    let checksum = c.finalize();
    format!("{}{}{}", ADDRESS_PREFIX, hex::encode(hash), hex::encode(&checksum.as_bytes()[..2]))
}

pub fn encode_key_file(id: &Identity) -> Vec<u8> {
    let mut out = Vec::with_capacity(KEY_FILE_LEN);
    out.extend_from_slice(KEY_FILE_MAGIC);
    out.push(SIG_VERSION);
    out.extend_from_slice(&id.seed);
    out
}

/// Parse a key file. A raw 32-byte file is the pre-migration Ed25519 layout and
/// is refused by name, as the node refuses it.
pub fn decode_key_file(bytes: &[u8]) -> Result<Identity, String> {
    if bytes.len() == SEED_LEN {
        return Err("This is an old 32-byte key file from before the post-quantum upgrade. \
                    Re-wrap it with `retium_keygen --wrap-legacy <old.sk> --out <new.sk>` \
                    or generate a new identity.".to_string());
    }
    if bytes.len() != KEY_FILE_LEN {
        return Err(format!("Invalid key file: expected {} bytes, got {}", KEY_FILE_LEN, bytes.len()));
    }
    if &bytes[..4] != KEY_FILE_MAGIC {
        return Err("Invalid key file: missing RTSK header".to_string());
    }
    if bytes[4] != SIG_VERSION {
        return Err(format!("Unsupported key file version {}", bytes[4]));
    }
    let seed: [u8; SEED_LEN] = bytes[5..].try_into().expect("KEY_FILE_LEN fixes this");
    Ok(Identity::from_seed(&seed))
}
