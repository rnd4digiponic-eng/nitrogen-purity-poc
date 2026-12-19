#pragma once
// Host-only filesystem model with deterministic failure injection.
#include <map>
#include <string>
#include <vector>
#include <cstring>
#include <algorithm>
#include <cstdint>
namespace host {
inline std::map<std::string,std::vector<uint8_t>> files;
inline bool failFileWrite=false;
inline bool failRename=false;
}
class File {
    std::string path_;
    size_t cursor_=0;
    size_t directoryCursor_=0;
    bool valid_=false;
    bool directory_=false;
    std::vector<std::string> directoryEntries_{};
public:
    File()=default;
    File(const std::string&p,bool valid):path_(p),valid_(valid){}
    static File directory(const std::string&p){
        File result(p,true);result.directory_=true;
        const std::string prefix=p.back()=='/'?p:p+"/";
        for(const auto&entry:host::files)if(entry.first.rfind(prefix,0)==0)result.directoryEntries_.push_back(entry.first);
        return result;
    }
    explicit operator bool()const{return valid_;}
    bool isDirectory()const{return valid_&&directory_;}
    const char*name()const{return path_.c_str();}
    File openNextFile(){if(!isDirectory()||directoryCursor_>=directoryEntries_.size())return {};return File(directoryEntries_[directoryCursor_++],true);}
    size_t size()const{return valid_&&!directory_?host::files.at(path_).size():0;}
    size_t read(uint8_t*out,size_t length){if(!valid_)return 0;auto&v=host::files[path_];const size_t n=std::min(length,v.size()-std::min(cursor_,v.size()));std::memcpy(out,v.data()+cursor_,n);cursor_+=n;return n;}
    size_t readBytes(char*out,size_t length){return read(reinterpret_cast<uint8_t*>(out),length);}
    size_t write(const uint8_t*data,size_t length){if(!valid_||host::failFileWrite)return 0;auto&v=host::files[path_];if(v.size()<cursor_+length)v.resize(cursor_+length);std::memcpy(v.data()+cursor_,data,length);cursor_+=length;return length;}
    bool seek(size_t value){if(!valid_||value>size())return false;cursor_=value;return true;}
    void flush(){}
    void close(){valid_=false;directoryEntries_.clear();}
};
class HostLittleFS {
public:
    bool exists(const char*p)const{return host::files.count(p)>0;}
    bool mkdir(const char*){return true;}
    File open(const char*p,const char*mode){if(mode[0]=='w'){host::files[p].clear();return File(p,true);}if(std::strcmp(p,"/outbox")==0)return File::directory(p);return File(p,exists(p));}
    bool remove(const char*p){return host::files.erase(p)>0;}
    bool rename(const char*from,const char*to){if(host::failRename||!exists(from))return false;host::files[to]=std::move(host::files[from]);host::files.erase(from);return true;}
    size_t usedBytes()const{size_t n=0;for(const auto&f:host::files)n+=f.second.size();return n;}
    size_t totalBytes()const{return 196608;}
};
inline HostLittleFS LittleFS;
