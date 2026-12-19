#include "board_config.h"

#include <cassert>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>

namespace {
std::string trim(std::string value){
    const auto first=value.find_first_not_of(" \t\r\n");
    if(first==std::string::npos)return {};
    const auto last=value.find_last_not_of(" \t\r\n");
    return value.substr(first,last-first+1U);
}
}

int main(int argc,char**argv){
    assert(argc==2);
    assert(std::string(board::LITTLEFS_PARTITION_LABEL)=="littlefs");
    assert(std::string(board::LITTLEFS_BASE_PATH)=="/littlefs");
    std::ifstream input(argv[1]);assert(input.good());
    bool found=false;std::string line;
    while(std::getline(input,line)){
        if(line.empty()||line[0]=='#')continue;
        std::stringstream row(line);std::string name,type,subtype;
        std::getline(row,name,',');std::getline(row,type,',');std::getline(row,subtype,',');
        if(trim(name)==board::LITTLEFS_PARTITION_LABEL){
            assert(trim(type)=="data");assert(trim(subtype)=="spiffs");found=true;break;
        }
    }
    assert(found);
    std::cout<<"partition_contract: firmware label matches LittleFS partition\n";
    return 0;
}
