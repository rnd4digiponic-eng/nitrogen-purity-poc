#pragma once
// Compatibility adapter for exercising production storage code on the host.
// ESP32 production still links the real mbedTLS library.
#include <openssl/sha.h>
using mbedtls_sha256_context=SHA256_CTX;
inline void mbedtls_sha256_init(mbedtls_sha256_context*){}
inline void mbedtls_sha256_free(mbedtls_sha256_context*){}
inline int mbedtls_sha256_starts_ret(mbedtls_sha256_context*c,int){return SHA256_Init(c)==1?0:-1;}
inline int mbedtls_sha256_update_ret(mbedtls_sha256_context*c,const unsigned char*p,size_t n){return SHA256_Update(c,p,n)==1?0:-1;}
inline int mbedtls_sha256_finish_ret(mbedtls_sha256_context*c,unsigned char*out){return SHA256_Final(out,c)==1?0:-1;}
inline int mbedtls_sha256_ret(const unsigned char*p,size_t n,unsigned char*out,int){return SHA256(p,n,out)?0:-1;}
