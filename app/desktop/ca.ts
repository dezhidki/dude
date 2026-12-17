// dude's own connections (the sign-in's token fetch, IMAP and SMTP, EWS, Google Calendar) trust the OS's CAs too, so a
// company CA behind TLS inspection works: the fuse that keeps NODE_OPTIONS out unsets NODE_EXTRA_CA_CERTS as well (AN1).
// On Linux the OS store follows SSL_CERT_FILE and SSL_CERT_DIR: a same-user path in, like LD_PRELOAD (security.md)
import tls from 'node:tls';

tls.setDefaultCACertificates([...tls.getCACertificates('bundled'), ...tls.getCACertificates('system')]);
