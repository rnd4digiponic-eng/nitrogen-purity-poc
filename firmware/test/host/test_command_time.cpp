#include "protocol/command_time.h"
#include <cassert>
#include <iostream>

int main(){
    using CommandTime::parseUtcMs;
    using CommandTime::validate;
    int64_t now=0,next=0;
    assert(parseUtcMs("2026-09-22T00:00:00.125Z",now));
    assert(parseUtcMs("2026-09-22T00:00:00.126Z",next)&&next-now==1);
    assert(!parseUtcMs("2026-02-29T00:00:00.000Z",next));
    assert(parseUtcMs("2024-02-29T00:00:00.000Z",next));
    assert(!parseUtcMs("2026-04-31T00:00:00.000Z",next));
    assert(!parseUtcMs("2026-09-22T00:00:60.000Z",next));
    assert(!parseUtcMs("2026-09-22T00:00:00Z",next));
    assert(!parseUtcMs("2026-09-22T00:00:00.12xZ",next));
    const char*issued="2026-09-22T00:00:00.125Z";
    const char*expires="2026-09-22T00:00:30.125Z";
    assert(validate(issued,expires,false,true,now,2000)==CommandTimeResult::Allowed);
    assert(validate(issued,expires,false,true,now+29999,2000)==CommandTimeResult::Allowed);
    assert(validate(issued,expires,false,true,now+30000,2000)==CommandTimeResult::Expired);
    assert(validate(issued,expires,false,true,now-2001,2000)==CommandTimeResult::IssuedInFuture);
    assert(validate(issued,expires,false,true,now-2000,2000)==CommandTimeResult::Allowed);
    assert(validate(issued,expires,false,false,0,2000)==CommandTimeResult::TimeNotValid);
    assert(validate(issued,expires,true,false,0,2000)==CommandTimeResult::Allowed);
    assert(validate(issued,"2026-09-22T00:00:30.124Z",false,true,now,2000)==CommandTimeResult::InvalidWindow);
    assert(validate(issued,"2026-09-22T00:10:00.126Z",true,false,0,2000)==CommandTimeResult::InvalidWindow);
    assert(validate(issued,issued,true,false,0,2000)==CommandTimeResult::InvalidWindow);
    assert(validate(expires,issued,true,false,0,2000)==CommandTimeResult::InvalidWindow);
    std::cout<<"command_time: 20 assertions passed\n";
}
