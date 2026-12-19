#include "protocol/command_time.h"
#include <cstring>

namespace CommandTime {
bool parseUtcMs(const char* value, int64_t& output) {
    if(!value||std::strlen(value)!=24)return false;
    for(int i=0;i<24;++i){
        char expected=0;
        switch(i){case 4:case 7:expected='-';break;case 10:expected='T';break;
            case 13:case 16:expected=':';break;case 19:expected='.';break;case 23:expected='Z';break;}
        if(expected){if(value[i]!=expected)return false;}
        else if(value[i]<'0'||value[i]>'9')return false;
    }
    auto number=[&](int start,int count){int out=0;for(int i=0;i<count;++i)out=out*10+value[start+i]-'0';return out;};
    const int year=number(0,4),month=number(5,2),day=number(8,2);
    const int hour=number(11,2),minute=number(14,2),second=number(17,2),ms=number(20,3);
    if(year<2020||year>9999||month<1||month>12||hour>23||minute>59||second>59)return false;
    const auto leap=[](int y){return y%4==0&&(y%100!=0||y%400==0);};
    constexpr int daysInMonth[]={31,28,31,30,31,30,31,31,30,31,30,31};
    const int maximum=daysInMonth[month-1]+(month==2&&leap(year)?1:0);
    if(day<1||day>maximum)return false;
    auto leapYears=[](int through){return through/4-through/100+through/400;};
    int64_t days=365LL*(year-1970)+leapYears(year-1)-leapYears(1969);
    for(int m=1;m<month;++m)days+=daysInMonth[m-1]+(m==2&&leap(year)?1:0);
    days+=day-1;
    output=(((days*24+hour)*60+minute)*60+second)*1000+ms;
    return true;
}

CommandTimeResult validate(const char* issuedAt,const char* expiresAt,bool limited,
                          bool valid,int64_t nowMs,uint32_t tolerance){
    int64_t issued=0,expires=0;
    if(!parseUtcMs(issuedAt,issued)||!parseUtcMs(expiresAt,expires))return CommandTimeResult::InvalidWindow;
    const int64_t span=expires-issued;
    if(span<=0||span>600000||(!limited&&span<30000))return CommandTimeResult::InvalidWindow;
    if(!valid)return limited?CommandTimeResult::Allowed:CommandTimeResult::TimeNotValid;
    if(issued>nowMs+static_cast<int64_t>(tolerance))return CommandTimeResult::IssuedInFuture;
    if(nowMs>=expires)return CommandTimeResult::Expired;
    return CommandTimeResult::Allowed;
}
}
