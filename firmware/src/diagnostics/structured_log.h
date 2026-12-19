#pragma once
class StructuredLog {
public:
    static void info(const char*event,const char*messageId=nullptr,const char*detail=nullptr);
    static void warning(const char*event,const char*code,const char*messageId=nullptr);
    static void error(const char*event,const char*code,const char*messageId=nullptr);
};
